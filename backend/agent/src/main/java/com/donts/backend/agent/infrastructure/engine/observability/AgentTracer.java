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
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.opentelemetry.api.OpenTelemetry;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanBuilder;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.context.Context;
import io.opentelemetry.context.ContextKey;
import io.opentelemetry.instrumentation.reactor.v3_1.ContextPropagationOperator;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.util.context.ContextView;

/**
 * DontsKb Agent 统一 Langfuse OpenTelemetry 追踪门面。
 *
 * <p>未启用时所有入口零分配直通；启用时基于独立受管 {@link LangfuseSdkHandle} 产出带完整业务载荷、
 * 真实模型名、TTFT 与互斥 Token 分桶的父子 Span 树。
 */
@Component
public class AgentTracer {
  /** Instrumentation 范围名称。 */
  private static final String INSTRUMENTATION_NAME = "com.donts.backend.agent";

  /** 在当前 OTel Context 中保存并行工具调用 Span 映射的键，供子 Agent 精准挂接父工具。 */
  static final ContextKey<Map<String, Span>> ACTIVE_TOOL_SPANS =
      ContextKey.named("dontskb.langfuse.active_tool_spans");

  /** 在当前 OTel Context 中保存工具真实耗时回调映射的键，避免并行批处理时延掩盖单工具真实耗时。 */
  static final ContextKey<Map<String, java.util.function.LongConsumer>>
      ACTIVE_TOOL_DURATION_RECORDERS =
          ContextKey.named("dontskb.langfuse.active_tool_duration_recorders");

  /** 单工具真实执行毫秒耗时 OTel 属性名。 */
  public static final String ATTR_TOOL_ACTUAL_DURATION_MS = "dontskb.tool.actual_duration_ms";

  /** Langfuse 观察类型属性键。 */
  static final String ATTR_OBS_TYPE = "langfuse.observation.type";

  /** Langfuse 观察输入属性键。 */
  static final String ATTR_OBS_INPUT = "langfuse.observation.input";

  /** Langfuse 观察输出属性键。 */
  static final String ATTR_OBS_OUTPUT = "langfuse.observation.output";

  /** Langfuse 观察级别属性键。 */
  static final String ATTR_OBS_LEVEL = "langfuse.observation.level";

  /** Langfuse 观察状态消息属性键。 */
  static final String ATTR_OBS_STATUS_MSG = "langfuse.observation.status_message";

  /** Langfuse 观察元数据键前缀。 */
  static final String ATTR_OBS_META_PREFIX = "langfuse.observation.metadata.";

  /** Langfuse 会话聚合键。 */
  private static final String ATTR_SESSION_ID = "langfuse.session.id";

  /** Langfuse 用户归属键。 */
  private static final String ATTR_USER_ID = "langfuse.user.id";

  /** Langfuse Trace 名称键。 */
  private static final String ATTR_TRACE_NAME = "langfuse.trace.name";

  /** Langfuse 环境标识键。 */
  private static final String ATTR_ENVIRONMENT = "langfuse.environment";

  /** Langfuse 模型名称键。 */
  private static final String ATTR_MODEL_NAME = "langfuse.observation.model.name";

  /** Langfuse 模型参数键。 */
  private static final String ATTR_MODEL_PARAMS = "langfuse.observation.model.parameters";

  /** Langfuse 首字时间键（TTFT）。 */
  private static final String ATTR_COMPLETION_START = "langfuse.observation.completion_start_time";

  /** OpenTelemetry GenAI 操作名键。 */
  private static final String ATTR_GEN_AI_OP = "gen_ai.operation.name";

  /** OpenTelemetry GenAI 提供商键。 */
  private static final String ATTR_GEN_AI_PROVIDER = "gen_ai.provider.name";

  /** OpenTelemetry GenAI 请求模型键。 */
  private static final String ATTR_GEN_AI_REQ_MODEL = "gen_ai.request.model";

  /** OpenTelemetry GenAI 响应模型键。 */
  private static final String ATTR_GEN_AI_RESP_MODEL = "gen_ai.response.model";

  /** OpenTelemetry GenAI 响应标识键。 */
  private static final String ATTR_GEN_AI_RESP_ID = "gen_ai.response.id";

  /** 正常完成日志级别。 */
  public static final String LEVEL_DEFAULT = "DEFAULT";

  /** 告警或取消日志级别。 */
  public static final String LEVEL_WARNING = "WARNING";

  /** 失败日志级别。 */
  public static final String LEVEL_ERROR = "ERROR";

  /** 单例 no-op 追踪器。 */
  private static final AgentTracer NOOP = new AgentTracer(OpenTelemetry.noop(), false, null);

  /** OTel Tracer 实例。 */
  private final Tracer tracer;

  /** 追踪是否处于激活状态。 */
  private final boolean enabled;

  /** 可选环境标识（写入 langfuse.environment）。 */
  private final String environment;

  /**
   * Spring 装配构造器。
   *
   * @param handle 受管 Langfuse OTel SDK 句柄
   */
  @Autowired
  public AgentTracer(LangfuseSdkHandle handle) {
    this(
        handle == null ? OpenTelemetry.noop() : handle.openTelemetry(),
        handle != null && handle.isEnabled(),
        handle == null ? null : handle.environment());
  }

  private AgentTracer(OpenTelemetry openTelemetry, boolean enabled, String environment) {
    if (enabled) {
      LangfuseSdkHandle.ensureReactorPropagationHook();
    }
    this.tracer = openTelemetry.getTracer(INSTRUMENTATION_NAME);
    this.enabled = enabled;
    this.environment = environment;
  }

  /**
   * 返回零开销的 no-op 追踪器，供脱离 Spring 容器的单测默认使用。
   *
   * @return 禁用态追踪器
   */
  public static AgentTracer noop() {
    return NOOP;
  }

  /**
   * 构造供同包单元测试使用的内存态追踪器。
   *
   * @param openTelemetry 测试用 OpenTelemetrySdk
   * @param environment 可选环境标签
   * @return 激活态追踪器
   */
  static AgentTracer forTesting(OpenTelemetry openTelemetry, String environment) {
    return new AgentTracer(openTelemetry, true, environment);
  }

  /**
   * 返回当前追踪器是否处于启用状态。
   *
   * @return 已启用返回 true
   */
  public boolean isEnabled() {
    return enabled;
  }

  /**
   * 暴露底层 OTel Tracer 供同包中间件创建工具 Span。
   *
   * @return OTel Tracer
   */
  Tracer otelTracer() {
    return tracer;
  }

  /**
   * 按当前线程 OTel Context 开启一条业务根 Span 或子 Span。
   *
   * @param request Span 属性描述
   * @return 新开启的 Span（关闭态返回 {@link Span#getInvalid()}）
   */
  public Span startSpan(TraceRequest request) {
    return startSpan(request, Context.current());
  }

  /**
   * 按显式父 OTel Context 开启一条 Span。
   *
   * @param request Span 属性描述
   * @param parentContext 显式父上下文，为空时回退 {@link Context#current()}
   * @return 新开启的 Span（关闭态返回 {@link Span#getInvalid()}）
   */
  public Span startSpan(TraceRequest request, Context parentContext) {
    if (!enabled || request == null) {
      return Span.getInvalid();
    }
    Context parent = parentContext == null ? Context.current() : parentContext;
    SpanBuilder builder = tracer.spanBuilder(nonBlankOrDefault(request.spanName(), "dontskb.span"));
    builder.setParent(parent);
    Span span = builder.startSpan();
    applyTraceRequest(span, request);
    return span;
  }

  /**
   * 正常结束业务 Span（不调用 {@code span.end()}，由调用方 finally 确保精确关闭一次）。
   *
   * @param span 目标 Span
   * @param output 可选输出载荷
   * @param level 可选观察级别（默认 DEFAULT）
   * @param statusMessage 可选状态说明
   */
  public void finishSpan(Span span, Object output, String level, String statusMessage) {
    if (!enabled || span == null || !span.getSpanContext().isValid()) {
      return;
    }
    if (output != null) {
      span.setAttribute(ATTR_OBS_OUTPUT, formatPayload(output));
    }
    String effectiveLevel = hasText(level) ? level : LEVEL_DEFAULT;
    span.setAttribute(ATTR_OBS_LEVEL, effectiveLevel);
    if (hasText(statusMessage)) {
      span.setAttribute(ATTR_OBS_STATUS_MSG, statusMessage);
    }
    if (LEVEL_ERROR.equals(effectiveLevel)) {
      span.setStatus(StatusCode.ERROR, hasText(statusMessage) ? statusMessage : "error");
    } else {
      span.setStatus(StatusCode.OK);
    }
  }

  /**
   * 在 Span 上记录凭据安全异常（不调用 {@code span.end()}）。
   *
   * @param span 目标 Span
   * @param failure 捕获到的异常
   */
  public void failSpan(Span span, Throwable failure) {
    if (!enabled || span == null || !span.getSpanContext().isValid()) {
      return;
    }
    SafeErrorRecorder.recordError(span, failure);
  }

  /**
   * 为反应式 {@link Mono} 入口建立完整生命周期绑定的 Span 并透传 OTel Context。
   *
   * @param request Span 属性描述
   * @param body 接收当前 Span 的业务 Mono 工厂
   * @param <T> 返回值类型
   * @return 带追踪的 Mono
   */
  public <T> Mono<T> traceMono(TraceRequest request, Function<Span, Mono<T>> body) {
    if (!enabled) {
      return body.apply(Span.getInvalid());
    }
    return Mono.deferContextual(
        ctxView -> {
          Context parent = resolveCurrentContext(ctxView);
          Span span = startSpan(request, parent);
          Context otelCtx = span.storeInContext(parent);
          AtomicBoolean ended = new AtomicBoolean(false);
          Mono<T> downstream;
          try {
            downstream = body.apply(span);
          } catch (RuntimeException | Error failure) {
            if (ended.compareAndSet(false, true)) {
              safelyFailAndEnd(span, failure);
            }
            if (failure instanceof Error err) {
              throw err;
            }
            return Mono.error(failure);
          }
          return withOtelContext(
              downstream
                  .doOnSuccess(
                      value -> {
                        if (ended.compareAndSet(false, true)) {
                          safelyFinishAndEnd(span, value, LEVEL_DEFAULT, null);
                        }
                      })
                  .doOnError(
                      error -> {
                        if (ended.compareAndSet(false, true)) {
                          safelyFailAndEnd(span, error);
                        }
                      })
                  .doOnCancel(
                      () -> {
                        if (ended.compareAndSet(false, true)) {
                          safelyFinishAndEnd(span, null, LEVEL_WARNING, "cancelled");
                        }
                      }),
              otelCtx);
        });
  }

  /**
   * 包装单次模型流式调用，产出完整 Langfuse Generation Span（含真实模型名、TTFT、完整输入输出与互斥用量）。
   *
   * @param context 模型调用追踪上下文
   * @param messages 完整入参消息列表
   * @param tools 可选工具定义列表
   * @param options 本次生成参数
   * @param rawStream 底层模型流
   * @return 带追踪的模型流
   */
  public Flux<ChatResponse> traceModelStream(
      ModelCallTraceContext context,
      List<Msg> messages,
      List<ToolSchema> tools,
      GenerateOptions options,
      Flux<ChatResponse> rawStream) {
    if (!enabled) {
      return rawStream;
    }
    return Flux.deferContextual(
        ctxView -> {
          Context parent = resolveCurrentContext(ctxView);
          String modelName =
              context != null && hasText(context.modelName())
                  ? context.modelName().strip()
                  : "unknown";
          Span span = startGenerationSpan(parent, modelName, context, messages, tools, options);
          Context otelCtx = span.storeInContext(parent);
          GenerationAccumulator accumulator = new GenerationAccumulator(span);
          AtomicBoolean ended = new AtomicBoolean(false);
          return withOtelContext(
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
                            span.setAttribute(ATTR_OBS_LEVEL, LEVEL_DEFAULT);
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
                            span.setAttribute(ATTR_OBS_LEVEL, LEVEL_WARNING);
                            span.setAttribute(ATTR_OBS_STATUS_MSG, "cancelled");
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

  /**
   * 为独立 {@code ReActAgent} 调用点包装 {@link Model}；禁用态直接返回原对象。
   *
   * @param delegate 底层模型实例
   * @param context 追踪上下文
   * @return 包装后的模型实例
   */
  public Model wrapModel(Model delegate, ModelCallTraceContext context) {
    if (!enabled || delegate == null) {
      return delegate;
    }
    return new TracedModel(delegate, this, context);
  }

  /**
   * 构造挂载到 Harness / ReActAgent 的最外层追踪中间件；禁用态返回 null。
   *
   * @param agentName Agent 标识名
   * @return 中间件实例或 null
   */
  public LangfuseAgentMiddleware middleware(String agentName) {
    return enabled ? new LangfuseAgentMiddleware(this, agentName) : null;
  }

  /**
   * 将单工具真实执行毫秒耗时写入当前调用对应的 OTel Span（优先命中并行批次的精确 {@code callId}）。
   *
   * @param callId 当前工具调用 ID，可为空
   * @param durationMs 真实执行毫秒耗时
   */
  public static void recordToolActualDuration(String callId, long durationMs) {
    recordToolActualDuration(Context.current(), callId, durationMs);
  }

  /**
   * 结合 Reactor {@link ContextView} 将单工具真实执行毫秒耗时写入当前调用对应的 OTel Span，
   * 避免异步调度切换线程后丢失并行批次的精确 Span 映射。
   *
   * @param ctxView 当前 Reactor 上下文视图，可为空
   * @param callId 当前工具调用 ID，可为空
   * @param durationMs 真实执行毫秒耗时
   */
  public static void recordToolActualDuration(ContextView ctxView, String callId, long durationMs) {
    recordToolActualDuration(resolveOtelContext(ctxView), callId, durationMs);
  }

  /**
   * 基于显式捕获的 OTel {@link Context} 写入单工具真实执行毫秒耗时；并行多工具批次未命中精确 {@code callId}
   * 时绝不回退写入外层父 Agent Span。
   *
   * @param otelContext 捕获的 OTel 上下文，可为空
   * @param callId 当前工具调用 ID，可为空
   * @param durationMs 真实执行毫秒耗时
   */
  public static void recordToolActualDuration(Context otelContext, String callId, long durationMs) {
    long safeDuration = Math.max(0L, durationMs);
    Context current = otelContext == null ? Context.current() : otelContext;
    Map<String, java.util.function.LongConsumer> recorders =
        current.get(ACTIVE_TOOL_DURATION_RECORDERS);
    Map<String, Span> toolSpans = current.get(ACTIVE_TOOL_SPANS);
    if (hasText(callId)) {
      if (recorders != null) {
        java.util.function.LongConsumer recorder = recorders.get(callId);
        if (recorder != null) {
          recorder.accept(safeDuration);
          return;
        }
      }
      if (toolSpans != null) {
        Span matched = toolSpans.get(callId);
        if (matched != null && matched.getSpanContext().isValid()) {
          matched.setAttribute(ATTR_TOOL_ACTUAL_DURATION_MS, safeDuration);
          return;
        }
      }
    }
    if ((recorders != null && recorders.size() > 1)
        || (toolSpans != null && toolSpans.size() > 1)) {
      return;
    }
    Span active = Span.fromContext(current);
    if (active.getSpanContext().isValid()) {
      active.setAttribute(ATTR_TOOL_ACTUAL_DURATION_MS, safeDuration);
    }
  }

  /**
   * 从 Reactor ContextView 与线程本地上下文解析当前 OTel Context（供异步工具包装捕获精确 Span 上下文）。
   *
   * @param ctxView Reactor 上下文视图，可为空
   * @return 生效的 OTel Context
   */
  public static Context resolveOtelContext(ContextView ctxView) {
    if (ctxView == null) {
      return Context.current();
    }
    return ContextPropagationOperator.getOpenTelemetryContextFromContextView(
        ctxView, Context.current());
  }

  /**
   * 从 Reactor ContextView 与线程本地上下文解析当前 OTel Context。
   *
   * @param ctxView Reactor 上下文视图，可为空
   * @return 生效的 OTel Context
   */
  Context resolveCurrentContext(ContextView ctxView) {
    return resolveOtelContext(ctxView);
  }

  /**
   * 解析指定 {@code delegate_tasks} 工具调用对应的精确父 Span 上下文，供派生子 Agent 挂接。
   *
   * @param ctxView 当前 Reactor 上下文视图，可为空
   * @param toolCallId 当前 {@code delegate_tasks} 的工具调用 ID
   * @return 指向该工具 Span 的 OTel Context（若未找到则回退当前父上下文）
   */
  public Context resolveDelegatedToolParent(ContextView ctxView, String toolCallId) {
    Context current = resolveCurrentContext(ctxView);
    if (!enabled || !hasText(toolCallId)) {
      return current;
    }
    Map<String, Span> toolSpans = current.get(ACTIVE_TOOL_SPANS);
    if (toolSpans == null) {
      return current;
    }
    Span matched = toolSpans.get(toolCallId);
    return matched == null ? current : matched.storeInContext(current);
  }

  /**
   * 构造仅包含指定 OTel Context 的隔离 Reactor Context（供 {@code DelegateTasksTool} 替代裸 {@code Context.empty()}）。
   *
   * @param otelContext 需要向下游透传的 OTel Context
   * @return 干净且携带 OTel Context 的 Reactor Context
   */
  public reactor.util.context.Context isolatedReactorContext(Context otelContext) {
    if (!enabled || otelContext == null) {
      return reactor.util.context.Context.empty();
    }
    return ContextPropagationOperator.storeOpenTelemetryContext(
        reactor.util.context.Context.empty(), otelContext);
  }

  /**
   * 向反应式 {@link Flux} 注入指定 OTel Context，确保异步切换线程与自定义 Reactor Context 读取一致可见。
   *
   * @param stream 目标流
   * @param otelContext 待注入的 OTel Context
   * @param <T> 元素类型
   * @return 绑定上下文后的流
   */
  public <T> Flux<T> withOtelContext(Flux<T> stream, Context otelContext) {
    if (!enabled || otelContext == null) {
      return stream;
    }
    return ContextPropagationOperator.runWithContext(stream, otelContext)
        .contextWrite(
            ctx -> ContextPropagationOperator.storeOpenTelemetryContext(ctx, otelContext));
  }

  /**
   * 向反应式 {@link Mono} 注入指定 OTel Context。
   *
   * @param mono 目标单值流
   * @param otelContext 待注入的 OTel Context
   * @param <T> 元素类型
   * @return 绑定上下文后的单值流
   */
  public <T> Mono<T> withOtelContext(Mono<T> mono, Context otelContext) {
    if (!enabled || otelContext == null) {
      return mono;
    }
    return ContextPropagationOperator.runWithContext(mono, otelContext)
        .contextWrite(
            ctx -> ContextPropagationOperator.storeOpenTelemetryContext(ctx, otelContext));
  }

  void safelyFinishAndEnd(Span span, Object output, String level, String statusMessage) {
    try {
      finishSpan(span, output, level, statusMessage);
    } catch (RuntimeException ignored) {
      /* 观测属性写入异常不阻断业务流。 */
    } finally {
      span.end();
    }
  }

  void safelyFailAndEnd(Span span, Throwable failure) {
    try {
      failSpan(span, failure);
    } catch (RuntimeException ignored) {
      /* 观测异常记录失败不覆盖业务异常。 */
    } finally {
      span.end();
    }
  }

  void applyEnvironment(Span span) {
    if (hasText(environment)) {
      span.setAttribute(ATTR_ENVIRONMENT, environment);
    }
  }

  private void applyTraceRequest(Span span, TraceRequest request) {
    if (hasText(request.observationType())) {
      span.setAttribute(ATTR_OBS_TYPE, request.observationType());
    }
    if (hasText(request.traceName())) {
      span.setAttribute(ATTR_TRACE_NAME, request.traceName());
    }
    if (hasText(request.sessionId())) {
      span.setAttribute(ATTR_SESSION_ID, request.sessionId());
    }
    if (hasText(request.userId())) {
      span.setAttribute(ATTR_USER_ID, request.userId());
    }
    applyEnvironment(span);
    if (request.input() != null) {
      span.setAttribute(ATTR_OBS_INPUT, formatPayload(request.input()));
    }
    applyMetadata(span, request.metadata());
  }

  private Span startGenerationSpan(
      Context parent,
      String modelName,
      ModelCallTraceContext context,
      List<Msg> messages,
      List<ToolSchema> tools,
      GenerateOptions options) {
    Span span = tracer.spanBuilder("chat " + modelName).setParent(parent).startSpan();
    span.setAttribute(ATTR_OBS_TYPE, "generation");
    span.setAttribute(ATTR_GEN_AI_OP, "chat");
    span.setAttribute(ATTR_GEN_AI_REQ_MODEL, modelName);
    span.setAttribute(ATTR_MODEL_NAME, modelName);
    String providerName = normalizeProvider(context == null ? null : context.apiStyle());
    if (providerName != null) {
      span.setAttribute(ATTR_GEN_AI_PROVIDER, providerName);
    }
    applyEnvironment(span);
    String parametersJson =
        serializeModelParameters(options, context == null ? null : context.apiStyle());
    if (parametersJson != null) {
      span.setAttribute(ATTR_MODEL_PARAMS, parametersJson);
    }
    span.setAttribute(
        ATTR_OBS_INPUT, LangfusePayloadSerializer.serializeModelInput(messages, tools));
    if (context != null) {
      if (hasText(context.requestId())) {
        span.setAttribute(ATTR_OBS_META_PREFIX + "request_id", context.requestId());
      }
      applyMetadata(span, context.metadata());
    }
    return span;
  }

  private static void applyMetadata(Span span, Map<String, Object> metadata) {
    if (metadata == null || metadata.isEmpty()) {
      return;
    }
    for (Map.Entry<String, Object> entry : metadata.entrySet()) {
      if (entry.getKey() == null || entry.getValue() == null) {
        continue;
      }
      String key = ATTR_OBS_META_PREFIX + entry.getKey();
      Object value = entry.getValue();
      if (value instanceof Boolean boolVal) {
        span.setAttribute(key, boolVal);
      } else if (value instanceof Integer intVal) {
        span.setAttribute(key, intVal.longValue());
      } else if (value instanceof Long longVal) {
        span.setAttribute(key, longVal);
      } else if (value instanceof Double doubleVal) {
        span.setAttribute(key, doubleVal);
      } else {
        span.setAttribute(key, String.valueOf(value));
      }
    }
  }

  private static String serializeModelParameters(GenerateOptions options, String apiStyle) {
    Map<String, Object> params = new LinkedHashMap<>();
    if (hasText(apiStyle)) {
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
      if (hasText(options.getReasoningEffort())) {
        params.put("reasoning_effort", options.getReasoningEffort());
      }
      if (options.getThinkingBudget() != null) {
        params.put("thinking_budget", options.getThinkingBudget());
      }
    }
    return params.isEmpty() ? null : LangfusePayloadSerializer.serializeJson(params);
  }

  private static String normalizeProvider(String apiStyle) {
    if (!hasText(apiStyle)) {
      return null;
    }
    if ("gemini".equalsIgnoreCase(apiStyle)) {
      return "google";
    }
    if ("responses".equalsIgnoreCase(apiStyle)) {
      return "openai";
    }
    return apiStyle.strip().toLowerCase(java.util.Locale.ROOT);
  }

  private static String formatPayload(Object payload) {
    if (payload instanceof String text) {
      return text;
    }
    return LangfusePayloadSerializer.serializeJson(payload);
  }

  private static String nonBlankOrDefault(String value, String fallback) {
    return hasText(value) ? value.strip() : fallback;
  }

  private static boolean hasText(String value) {
    return value != null && !value.isBlank();
  }

  /** 累积单次模型流式分片中的正文、思考、工具调用、TTFT 与用量。 */
  private static final class GenerationAccumulator {
    /** 当前 Generation Span。 */
    private final Span span;

    /** 累积的助手正文文本。 */
    private final StringBuilder text = new StringBuilder();

    /** 累积的助手思考文本。 */
    private final StringBuilder thinking = new StringBuilder();

    /** 累积并拼装流式工具调用参数。 */
    private final ToolCallsAccumulator toolCalls = new ToolCallsAccumulator();

    /** 是否已记录首字时间（TTFT）。 */
    private final AtomicBoolean firstTokenRecorded = new AtomicBoolean(false);

    /** 最近一次观察到的结束原因。 */
    private final AtomicReference<String> finishReason = new AtomicReference<>();

    /** 最近一次观察到的上游响应 ID。 */
    private final AtomicReference<String> responseId = new AtomicReference<>();

    /** 最近一次观察到的框架用量。 */
    private final AtomicReference<ChatUsage> lastUsage = new AtomicReference<>();

    private GenerationAccumulator(Span span) {
      this.span = span;
    }

    synchronized void accept(ChatResponse chunk) {
      if (chunk == null) {
        return;
      }
      if (hasText(chunk.getId())) {
        responseId.set(chunk.getId());
      }
      if (hasText(chunk.getFinishReason())) {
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
            ATTR_OBS_OUTPUT,
            LangfusePayloadSerializer.serializeModelOutput(
                text.toString(), thinking.toString(), calls, finishReason.get()));
      }
      if (hasText(responseId.get())) {
        span.setAttribute(ATTR_GEN_AI_RESP_ID, responseId.get());
      }
      if (context != null && context.responseModelSupplier() != null) {
        try {
          String responseModel = context.responseModelSupplier().get();
          if (hasText(responseModel)) {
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
