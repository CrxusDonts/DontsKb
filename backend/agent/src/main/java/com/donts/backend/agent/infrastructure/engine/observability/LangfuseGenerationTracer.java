package com.donts.backend.agent.infrastructure.engine.observability;

import io.agentscope.core.agent.accumulator.ToolCallsAccumulator;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.ToolSchema;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.context.Context;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.apache.commons.lang3.StringUtils;
import reactor.core.publisher.Flux;

/**
 * 单次模型流式调用的 Langfuse Generation Span 生命周期与增量累积器。
 *
 * <p>负责初始化 GenAI 与 Langfuse 模型生成属性、透传 OTel Context，并在流式输出期间采样首字时间（TTFT）、
 * 正文/思考/工具调用输出、上游响应模型名与互斥 Token 分桶。
 */
final class LangfuseGenerationTracer {
  /**
   * Langfuse 模型名称键。
   */
  private static final String ATTR_MODEL_NAME = "langfuse.observation.model.name";

  /**
   * Langfuse 模型参数键。
   */
  private static final String ATTR_MODEL_PARAMS = "langfuse.observation.model.parameters";

  /**
   * Langfuse 首字时间键（TTFT）。
   */
  private static final String ATTR_COMPLETION_START = "langfuse.observation.completion_start_time";

  /**
   * OpenTelemetry GenAI 操作名键。
   */
  private static final String ATTR_GEN_AI_OP = "gen_ai.operation.name";

  /**
   * OpenTelemetry GenAI 提供商键。
   */
  private static final String ATTR_GEN_AI_PROVIDER = "gen_ai.provider.name";

  /**
   * OpenTelemetry GenAI 请求模型键。
   */
  private static final String ATTR_GEN_AI_REQ_MODEL = "gen_ai.request.model";

  /**
   * OpenTelemetry GenAI 响应模型键。
   */
  private static final String ATTR_GEN_AI_RESP_MODEL = "gen_ai.response.model";

  /**
   * OpenTelemetry GenAI 响应标识键。
   */
  private static final String ATTR_GEN_AI_RESP_ID = "gen_ai.response.id";

  private LangfuseGenerationTracer() {}

  /**
   * 包装单次模型流式调用，产出完整 Langfuse Generation Span。
   *
   * @param tracer 所属追踪门面
   * @param context 模型调用追踪上下文
   * @param messages 完整入参消息列表
   * @param tools 可选工具定义列表
   * @param options 本次生成参数
   * @param rawStream 底层模型流
   * @return 带追踪的模型流
   */
  static Flux<ChatResponse> traceModelStream(
      AgentTracer tracer,
      ModelCallTraceContext context,
      List<Msg> messages,
      List<ToolSchema> tools,
      GenerateOptions options,
      Flux<ChatResponse> rawStream) {
    return Flux.deferContextual(
        ctxView -> {
          Context parent = tracer.resolveCurrentContext(ctxView);
          String modelName =
              context != null && StringUtils.isNotBlank(context.modelName())
                  ? context.modelName().strip()
                  : "unknown";
          Span span =
              startGenerationSpan(tracer, parent, modelName, context, messages, tools, options);
          Context otelCtx = span.storeInContext(parent);
          GenerationAccumulator accumulator = new GenerationAccumulator(span);
          AtomicBoolean ended = new AtomicBoolean(false);
          return tracer.withOtelContext(
              rawStream
                  .doOnNext(
                      chunk -> {
                        try {
                          accumulator.accept(chunk);
                        } catch (RuntimeException ignored) {
                          /* 观测采样异常不阻断业务流。 */
                        }
                      })
                  .doOnComplete(
                      () -> {
                        if (ended.compareAndSet(false, true)) {
                          try {
                            accumulator.complete(context);
                            span.setStatus(StatusCode.OK);
                            span.setAttribute(
                                AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_DEFAULT);
                          } catch (RuntimeException ignored) {
                            /* 观测收口异常不阻断业务流。 */
                          } finally {
                            span.end();
                          }
                        }
                      })
                  .doOnError(
                      error -> {
                        if (ended.compareAndSet(false, true)) {
                          try {
                            accumulator.complete(context);
                            SafeErrorRecorder.recordError(span, error);
                          } catch (RuntimeException ignored) {
                            /* 观测收口异常不覆盖业务错误。 */
                          } finally {
                            span.end();
                          }
                        }
                      })
                  .doOnCancel(
                      () -> {
                        if (ended.compareAndSet(false, true)) {
                          try {
                            accumulator.complete(context);
                            span.setAttribute(
                                AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_WARNING);
                            span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, "cancelled");
                          } catch (RuntimeException ignored) {
                            /* 观测收口异常不阻断取消信号。 */
                          } finally {
                            span.end();
                          }
                        }
                      }),
              otelCtx);
        });
  }

  private static Span startGenerationSpan(
      AgentTracer tracer,
      Context parent,
      String modelName,
      ModelCallTraceContext context,
      List<Msg> messages,
      List<ToolSchema> tools,
      GenerateOptions options) {
    Span span = tracer.otelTracer().spanBuilder("chat " + modelName).setParent(parent).startSpan();
    span.setAttribute(AgentTracer.ATTR_OBS_TYPE, "generation");
    span.setAttribute(ATTR_GEN_AI_OP, "chat");
    span.setAttribute(ATTR_GEN_AI_REQ_MODEL, modelName);
    span.setAttribute(ATTR_MODEL_NAME, modelName);
    String providerName = normalizeProvider(context == null ? null : context.apiStyle());
    if (providerName != null) {
      span.setAttribute(ATTR_GEN_AI_PROVIDER, providerName);
    }
    tracer.applyEnvironment(span);
    String parametersJson =
        serializeModelParameters(options, context == null ? null : context.apiStyle());
    if (parametersJson != null) {
      span.setAttribute(ATTR_MODEL_PARAMS, parametersJson);
    }
    span.setAttribute(
        AgentTracer.ATTR_OBS_INPUT, LangfusePayloadSerializer.serializeModelInput(messages, tools));
    if (context != null) {
      if (StringUtils.isNotBlank(context.requestId())) {
        span.setAttribute(AgentTracer.ATTR_OBS_META_PREFIX + "request_id", context.requestId());
      }
      LangfuseSpanAttributes.applyMetadata(span, context.metadata());
    }
    return span;
  }

  private static String serializeModelParameters(GenerateOptions options, String apiStyle) {
    Map<String, Object> params = new LinkedHashMap<>();
    if (StringUtils.isNotBlank(apiStyle)) {
      params.put("api_style", apiStyle);
    }
    if (options != null) {
      if (options.getMaxTokens() != null) {
        params.put("max_tokens", options.getMaxTokens());
      }
      if (options.getTemperature() != null) {
        params.put("temperature", options.getTemperature());
      }
      if (options.getTopP() != null) {
        params.put("top_p", options.getTopP());
      }
      if (options.getTopK() != null) {
        params.put("top_k", options.getTopK());
      }
      if (StringUtils.isNotBlank(options.getReasoningEffort())) {
        params.put("reasoning_effort", options.getReasoningEffort());
      }
      if (options.getThinkingBudget() != null) {
        params.put("thinking_budget", options.getThinkingBudget());
      }
    }
    return params.isEmpty() ? null : LangfusePayloadSerializer.serializeJson(params);
  }

  private static String normalizeProvider(String apiStyle) {
    if (StringUtils.isBlank(apiStyle)) {
      return null;
    }
    if ("gemini".equalsIgnoreCase(apiStyle)) {
      return "google";
    }
    if ("responses".equalsIgnoreCase(apiStyle)) {
      return "openai";
    }
    return apiStyle.strip().toLowerCase(Locale.ROOT);
  }

  /**
   * 累积单次模型流式分片中的正文、思考、工具调用、TTFT 与用量。
   */
  private static final class GenerationAccumulator {
    /**
     * 当前 Generation Span。
     */
    private final Span span;

    /**
     * 累积的助手正文文本。
     */
    private final StringBuilder text = new StringBuilder();

    /**
     * 累积的助手思考文本。
     */
    private final StringBuilder thinking = new StringBuilder();

    /**
     * 累积并拼装流式工具调用参数。
     */
    private final ToolCallsAccumulator toolCalls = new ToolCallsAccumulator();

    /**
     * 是否已记录首字时间（TTFT）。
     */
    private final AtomicBoolean firstTokenRecorded = new AtomicBoolean(false);

    /**
     * 最近一次观察到的结束原因。
     */
    private final AtomicReference<String> finishReason = new AtomicReference<>();

    /**
     * 最近一次观察到的上游响应 ID。
     */
    private final AtomicReference<String> responseId = new AtomicReference<>();

    /**
     * 最近一次观察到的框架用量。
     */
    private final AtomicReference<ChatUsage> lastUsage = new AtomicReference<>();

    private GenerationAccumulator(Span span) {
      this.span = span;
    }

    synchronized void accept(ChatResponse chunk) {
      if (chunk == null) {
        return;
      }
      if (StringUtils.isNotBlank(chunk.getId())) {
        responseId.set(chunk.getId());
      }
      if (StringUtils.isNotBlank(chunk.getFinishReason())) {
        finishReason.set(chunk.getFinishReason());
      }
      if (chunk.getUsage() != null) {
        lastUsage.set(chunk.getUsage());
      }
      if (chunk.getContent() == null) {
        return;
      }
      for (ContentBlock block : chunk.getContent()) {
        if (block instanceof TextBlock textBlock && textBlock.getText() != null) {
          if (!textBlock.getText().isEmpty()) {
            markFirstToken();
            text.append(textBlock.getText());
          }
        } else if (block instanceof ThinkingBlock thought && thought.getThinking() != null) {
          if (!thought.getThinking().isEmpty()) {
            markFirstToken();
            thinking.append(thought.getThinking());
          }
        } else if (block instanceof ToolUseBlock call) {
          markFirstToken();
          toolCalls.add(call);
        }
      }
    }

    synchronized void complete(ModelCallTraceContext context) {
      List<ToolUseBlock> calls = toolCalls.buildAllToolCalls();
      if (!text.isEmpty()
          || !thinking.isEmpty()
          || !calls.isEmpty()
          || finishReason.get() != null) {
        span.setAttribute(
            AgentTracer.ATTR_OBS_OUTPUT,
            LangfusePayloadSerializer.serializeModelOutput(
                text.toString(), thinking.toString(), calls, finishReason.get()));
      }
      if (StringUtils.isNotBlank(responseId.get())) {
        span.setAttribute(ATTR_GEN_AI_RESP_ID, responseId.get());
      }
      if (context != null && context.responseModelSupplier() != null) {
        try {
          String responseModel = context.responseModelSupplier().get();
          if (StringUtils.isNotBlank(responseModel)) {
            span.setAttribute(ATTR_GEN_AI_RESP_MODEL, responseModel);
          }
        } catch (RuntimeException ignored) {
          /* 上游响应模型回调异常不影响其余用量与 Span 收口。 */
        }
      }
      LangfuseUsageDetails usage = resolveUsage(context);
      if (usage != null) {
        usage.applyTo(span);
      }
    }

    private LangfuseUsageDetails resolveUsage(ModelCallTraceContext context) {
      if (context != null && context.usageSupplier() != null) {
        try {
          LangfuseUsageDetails fromWire =
              LangfuseUsageDetails.fromBreakdown(context.usageSupplier().get());
          if (fromWire != null) {
            return fromWire;
          }
        } catch (RuntimeException ignored) {
          /* 用量回调异常时回退框架 ChatUsage。 */
        }
      }
      return LangfuseUsageDetails.fromChatUsage(lastUsage.get());
    }

    private void markFirstToken() {
      if (firstTokenRecorded.compareAndSet(false, true)) {
        span.setAttribute(ATTR_COMPLETION_START, Instant.now().toString());
      }
    }
  }
}
