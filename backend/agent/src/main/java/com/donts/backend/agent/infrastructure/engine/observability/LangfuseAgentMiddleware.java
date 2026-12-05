package com.donts.backend.agent.infrastructure.engine.observability;

import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.ToolResultDataDeltaEvent;
import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.event.ToolResultTextDeltaEvent;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.DataBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Source;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.message.URLSource;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.middleware.AgentInput;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.tool.ToolSuspendException;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.context.Context;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Function;
import java.util.function.LongConsumer;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Flux;

/**
 * 挂载在 AgentScope 洋葱最外层（{@code order = 20000}）的 Langfuse 追踪中间件。
 *
 * <p>在 {@code onAgent} 透传外层 Agent 根 Span；在 {@code onActing} 为每个工具调用建立独立 {@code tool}
 * Span，精准区分挂起审批（{@code DEFAULT} + {@code awaiting_approval}）与真实错误，并记录单工具真实毫秒耗时。
 */
public final class LangfuseAgentMiddleware implements MiddlewareBase {
  /** 中间件优先级：AgentScope 2.0.5 数值越大越靠最外层，位于 TaskExecutionMiddleware (10000) 之外。 */
  public static final int ORDER = 20_000;

  /** OpenTelemetry GenAI 操作名键。 */
  private static final String ATTR_GEN_AI_OP = "gen_ai.operation.name";

  /** OpenTelemetry GenAI 工具名键。 */
  private static final String ATTR_GEN_AI_TOOL_NAME = "gen_ai.tool.name";

  /** OpenTelemetry GenAI 工具调用标识键。 */
  private static final String ATTR_GEN_AI_TOOL_CALL_ID = "gen_ai.tool.call.id";

  /** 等待人工审批或外部澄清挂起时的标准状态消息。 */
  private static final String STATUS_AWAITING_APPROVAL = "awaiting_approval";

  /** 统一追踪门面。 */
  private final AgentTracer tracer;

  /** 当前 Agent 显示名称。 */
  private final String agentName;

  LangfuseAgentMiddleware(AgentTracer tracer, String agentName) {
    this.tracer = tracer;
    this.agentName = StringUtils.defaultIfBlank(agentName, "agent");
  }

  @Override
  public int order() {
    return ORDER;
  }

  @Override
  public Flux<AgentEvent> onAgent(
      Agent agent,
      RuntimeContext ctx,
      AgentInput input,
      Function<AgentInput, Flux<AgentEvent>> next) {
    if (!tracer.isEnabled()) {
      return next.apply(input);
    }
    return Flux.deferContextual(
        ctxView -> {
          Context parent = tracer.resolveCurrentContext(ctxView);
          Span current = Span.fromContext(parent);
          if (current.getSpanContext().isValid()) {
            return tracer.withOtelContext(next.apply(input), parent);
          }
          String name = agent != null && agent.getName() != null ? agent.getName() : agentName;
          TraceRequest traceRequest =
              TraceRequest.builder()
                  .spanName("invoke_agent " + name)
                  .observationType("agent")
                  .input(
                      input == null
                          ? null
                          : LangfusePayloadSerializer.serializeModelInput(input.msgs(), List.of()))
                  .build();
          Span span = tracer.startSpan(traceRequest, parent);
          Context otelCtx = span.storeInContext(parent);
          AtomicBoolean ended = new AtomicBoolean(false);
          Flux<AgentEvent> downstream;
          try {
            downstream = next.apply(input);
          } catch (RuntimeException | Error failure) {
            if (ended.compareAndSet(false, true)) {
              tracer.safelyFailAndEnd(span, failure);
            }
            throw failure;
          }
          return tracer.withOtelContext(
              downstream
                  .doOnComplete(
                      () -> {
                        if (ended.compareAndSet(false, true)) {
                          tracer.safelyFinishAndEnd(span, null, AgentTracer.LEVEL_DEFAULT, null);
                        }
                      })
                  .doOnError(
                      error -> {
                        if (ended.compareAndSet(false, true)) {
                          tracer.safelyFailAndEnd(span, error);
                        }
                      })
                  .doOnCancel(
                      () -> {
                        if (ended.compareAndSet(false, true)) {
                          tracer.safelyFinishAndEnd(
                              span, null, AgentTracer.LEVEL_WARNING, "cancelled");
                        }
                      }),
              otelCtx);
        });
  }

  @Override
  public Flux<AgentEvent> onActing(
      Agent agent,
      RuntimeContext ctx,
      ActingInput input,
      Function<ActingInput, Flux<AgentEvent>> next) {
    if (!tracer.isEnabled() || input == null || CollectionUtils.isEmpty(input.toolCalls())) {
      return next.apply(input);
    }
    return Flux.deferContextual(
        ctxView -> {
          Context parent = tracer.resolveCurrentContext(ctxView);
          List<ToolUseBlock> calls = input.toolCalls();
          List<ToolSpanHandle> allHandles = new ArrayList<>(calls.size());
          Map<String, ToolSpanHandle> handles = new LinkedHashMap<>();
          Map<String, Span> spanByCallId = new LinkedHashMap<>();
          Map<String, LongConsumer> durationRecorders = new LinkedHashMap<>();
          for (int index = 0; index < calls.size(); index++) {
            ToolUseBlock call = calls.get(index);
            String toolName = Objects.requireNonNullElse(call.getName(), "unknown");
            String callId = StringUtils.defaultIfBlank(call.getId(), "call-" + index);
            Span toolSpan = startToolSpan(parent, toolName, callId, call.getInput());
            ToolSpanHandle handle = new ToolSpanHandle(toolSpan);
            allHandles.add(handle);
            handles.put(callId, handle);
            spanByCallId.put(callId, toolSpan);
            durationRecorders.put(callId, handle::recordActualDuration);
          }
          Context enriched =
              parent
                  .with(AgentTracer.ACTIVE_TOOL_SPANS, Map.copyOf(spanByCallId))
                  .with(AgentTracer.ACTIVE_TOOL_DURATION_RECORDERS, Map.copyOf(durationRecorders));
          if (allHandles.size() == 1) {
            Span onlySpan = allHandles.getFirst().span();
            enriched = onlySpan.storeInContext(enriched);
          }
          Flux<AgentEvent> downstream;
          try {
            downstream = next.apply(input);
          } catch (RuntimeException | Error failure) {
            closeRemainingFailed(allHandles, failure);
            throw failure;
          }
          return tracer.withOtelContext(
              downstream
                  .doOnNext(
                      event -> {
                        try {
                          handleToolEvent(handles, event);
                        } catch (RuntimeException ignored) {
                          /* 观测事件解析异常不阻断工具流。 */
                        }
                      })
                  .doOnComplete(() -> closeRemainingCompleted(allHandles))
                  .doOnError(error -> closeRemainingFailed(allHandles, error))
                  .doOnCancel(() -> closeRemainingCancelled(allHandles)),
              enriched);
        });
  }

  private Span startToolSpan(
      Context parent, String toolName, String callId, Map<String, Object> input) {
    Span span =
        tracer.otelTracer().spanBuilder("execute_tool " + toolName).setParent(parent).startSpan();
    span.setAttribute(AgentTracer.ATTR_OBS_TYPE, "tool");
    span.setAttribute(ATTR_GEN_AI_OP, "execute_tool");
    span.setAttribute(ATTR_GEN_AI_TOOL_NAME, toolName);
    span.setAttribute(ATTR_GEN_AI_TOOL_CALL_ID, callId);
    span.setAttribute(
        AgentTracer.ATTR_OBS_INPUT, LangfusePayloadSerializer.serializeToolInput(input));
    tracer.applyEnvironment(span);
    return span;
  }

  private static void handleToolEvent(Map<String, ToolSpanHandle> handles, AgentEvent event) {
    if (event instanceof ToolResultTextDeltaEvent delta) {
      ToolSpanHandle handle = handles.get(delta.getToolCallId());
      if (handle != null && delta.getDelta() != null) {
        handle.appendOutput(delta.getDelta());
      }
    } else if (event instanceof ToolResultDataDeltaEvent data) {
      ToolSpanHandle handle = handles.get(data.getToolCallId());
      if (handle != null) {
        handle.appendOutput(describeDataBlock(data.getData()));
      }
    } else if (event instanceof ToolResultEndEvent end) {
      ToolSpanHandle handle = handles.get(end.getToolCallId());
      if (handle != null) {
        handle.finishWithState(end.getState());
      }
    } else if (event instanceof RequireExternalExecutionEvent pending
        && pending.getToolCalls() != null) {
      for (ToolUseBlock call : pending.getToolCalls()) {
        ToolSpanHandle handle = handles.get(call.getId());
        if (handle != null) {
          handle.finishAwaitingApproval();
        }
      }
    }
  }

  private static String describeDataBlock(ContentBlock block) {
    if (block instanceof ImageBlock image) {
      return describeSource(image.getSource());
    }
    if (block instanceof DataBlock data) {
      return describeSource(data.getSource());
    }
    return LangfusePayloadSerializer.dataBlockPlaceholder(
        null, block == null ? "unknown" : block.getClass().getSimpleName(), 0L);
  }

  private static String describeSource(Source source) {
    if (source instanceof Base64Source base64) {
      int length = base64.getData() == null ? 0 : base64.getData().length();
      return LangfusePayloadSerializer.dataBlockPlaceholder(
          base64.getMediaType(), "base64", length);
    }
    if (source instanceof URLSource urlSource) {
      return LangfusePayloadSerializer.dataBlockPlaceholder(null, urlSource.getUrl(), 0L);
    }
    return LangfusePayloadSerializer.dataBlockPlaceholder(null, "binary", 0L);
  }

  private static void closeRemainingCompleted(List<ToolSpanHandle> handles) {
    for (ToolSpanHandle handle : handles) {
      handle.finishIfOpen(AgentTracer.LEVEL_DEFAULT, null, StatusCode.OK);
    }
  }

  private static void closeRemainingFailed(List<ToolSpanHandle> handles, Throwable error) {
    for (ToolSpanHandle handle : handles) {
      handle.failIfOpen(error);
    }
  }

  private static void closeRemainingCancelled(List<ToolSpanHandle> handles) {
    for (ToolSpanHandle handle : handles) {
      handle.finishIfOpen(AgentTracer.LEVEL_WARNING, "cancelled", StatusCode.UNSET);
    }
  }

  private static boolean isToolSuspend(Throwable error) {
    return error != null
        && ExceptionUtils.getThrowableList(error).stream()
            .anyMatch(ToolSuspendException.class::isInstance);
  }

  /** 单个工具调用 Span 的输出缓冲、真实耗时追踪与幂等收口句柄。 */
  private static final class ToolSpanHandle {
    /** 工具调用对应的 OTel Span。 */
    private final Span span;

    /** 单调时钟起点，用于在工具未显式上报真实耗时时提供精确兜底。 */
    private final long startedNanos = System.nanoTime();

    /** 完整累积的工具返回值文本。 */
    private final StringBuilder output = new StringBuilder();

    /** 防止重复结束 Span 的原子标记。 */
    private final AtomicBoolean ended = new AtomicBoolean(false);

    /** 是否已由内层调度器或包装层记录单工具真实毫秒耗时。 */
    private final AtomicBoolean actualDurationRecorded = new AtomicBoolean(false);

    private ToolSpanHandle(Span span) {
      this.span = span;
    }

    private Span span() {
      return span;
    }

    void recordActualDuration(long durationMs) {
      actualDurationRecorded.set(true);
      span.setAttribute(AgentTracer.ATTR_TOOL_ACTUAL_DURATION_MS, Math.max(0L, durationMs));
    }

    synchronized void appendOutput(String chunk) {
      output.append(chunk);
    }

    synchronized void finishAwaitingApproval() {
      finishIfOpen(AgentTracer.LEVEL_DEFAULT, STATUS_AWAITING_APPROVAL, StatusCode.OK);
    }

    synchronized void finishWithState(ToolResultState state) {
      if (!ended.compareAndSet(false, true)) {
        return;
      }
      try {
        flushOutput();
        ensureActualDurationRecorded();
        ToolResultState resolved = Objects.requireNonNullElse(state, ToolResultState.SUCCESS);
        switch (resolved) {
          case SUCCESS -> {
            span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_DEFAULT);
            span.setStatus(StatusCode.OK);
          }
          case RUNNING -> {
            span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_DEFAULT);
            span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, STATUS_AWAITING_APPROVAL);
            span.setStatus(StatusCode.OK);
          }
          case ERROR -> {
            span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_ERROR);
            span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, "tool_error");
            span.setStatus(StatusCode.ERROR, "tool_error");
          }
          case DENIED, INTERRUPTED -> {
            String status = resolved.name().toLowerCase(Locale.ROOT);
            span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_WARNING);
            span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, status);
            span.setStatus(StatusCode.UNSET);
          }
        }
      } catch (RuntimeException ignored) {
        /* 观测写入失败不阻断业务流。 */
      } finally {
        span.end();
      }
    }

    synchronized void finishIfOpen(String level, String statusMessage, StatusCode statusCode) {
      if (!ended.compareAndSet(false, true)) {
        return;
      }
      try {
        flushOutput();
        ensureActualDurationRecorded();
        span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, level);
        if (statusMessage != null) {
          span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, statusMessage);
        }
        if (statusCode == StatusCode.OK) {
          span.setStatus(StatusCode.OK);
        } else if (statusCode == StatusCode.ERROR) {
          span.setStatus(StatusCode.ERROR, statusMessage == null ? "error" : statusMessage);
        }
      } catch (RuntimeException ignored) {
        /* 观测写入失败不阻断业务流。 */
      } finally {
        span.end();
      }
    }

    synchronized void failIfOpen(Throwable error) {
      if (!ended.compareAndSet(false, true)) {
        return;
      }
      try {
        flushOutput();
        ensureActualDurationRecorded();
        if (isToolSuspend(error)) {
          span.setAttribute(AgentTracer.ATTR_OBS_LEVEL, AgentTracer.LEVEL_DEFAULT);
          span.setAttribute(AgentTracer.ATTR_OBS_STATUS_MSG, STATUS_AWAITING_APPROVAL);
          span.setStatus(StatusCode.OK);
        } else {
          SafeErrorRecorder.recordError(span, error);
        }
      } catch (RuntimeException ignored) {
        /* 观测异常记录失败不覆盖业务异常。 */
      } finally {
        span.end();
      }
    }

    private void ensureActualDurationRecorded() {
      if (actualDurationRecorded.compareAndSet(false, true)) {
        long elapsedMs =
            Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos));
        span.setAttribute(AgentTracer.ATTR_TOOL_ACTUAL_DURATION_MS, elapsedMs);
      }
    }

    private void flushOutput() {
      if (!output.isEmpty()) {
        span.setAttribute(AgentTracer.ATTR_OBS_OUTPUT, output.toString());
      }
    }
  }
}
