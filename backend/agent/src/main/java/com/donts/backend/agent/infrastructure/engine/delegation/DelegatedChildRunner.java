package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.delegation.ActiveDelegatedRunRegistry.ActiveRunHandle;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegatedStreamTracker.ThinkingSnapshot;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentEventType;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.ModelCallStartEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ThinkingBlockDeltaEvent;
import io.agentscope.core.event.ThinkingBlockEndEvent;
import io.agentscope.core.event.ToolCallStartEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.opentelemetry.api.trace.Span;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.util.context.Context;

/**
 * 负责驱动单个派生子 Agent 的完整流式执行生命周期：单停句柄注册、OTel Span 隔离挂接、事件消费及思考轨迹刷盘。
 */
@RequiredArgsConstructor
final class DelegatedChildRunner {
  /**
   * 思考轨迹摘要单行预览最大字符数。
   */
  private static final int MAX_THINKING_SUMMARY_CHARS = 180;

  /**
   * 子任务迭代与思考轨迹落库端口。
   */
  private final DelegatedTaskStore tasks;

  /**
   * 父运行租约围栏端口。
   */
  private final TaskFence fence;

  /**
   * 进程内活跃子任务单停信号注册表。
   */
  private final ActiveDelegatedRunRegistry activeRuns;

  /**
   * 隔离阻塞模型与存储 I/O 的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  /**
   * Langfuse OTel 追踪门面。
   */
  private final AgentTracer tracer;

  /**
   * 只读子工具集与模型装配器。
   */
  private final DelegatedReadOnlyToolset readOnlyToolset;

  /**
   * 终态裁决与结果持久化器。
   */
  private final DelegatedOutcomeFinalizer outcomeFinalizer;

  /**
   * 执行单个派生子任务并返回回传父模型的结构化结果条目。
   *
   * @param invocation 父调用上下文
   * @param callId 所属 {@code delegate_tasks} 工具调用标识
   * @param item 已准入的子任务视图
   * @param assignment 该子任务对应的分工输入
   * @return 异步单条子任务终态结果
   */
  Mono<DelegatedToolResultItem> run(
      DelegatedInvocation invocation,
      String callId,
      DelegatedTaskView item,
      DelegatedAssignment assignment) {
    return Mono.deferContextual(
            ctxView -> {
              // 1. 核验父运行仍存活，注册进程内单停句柄并计算本次子任务的动态超时上限。
              DelegatedAssignmentCodec.ensureActive(fence, invocation);
              long startedNanos = System.nanoTime();
              Duration childTimeout =
                  DelegatedAssignmentCodec.timeout(invocation.control(), invocation.modelOptions());
              ActiveRunHandle handle = activeRuns.register(item.id());
              DelegatedStreamTracker tracker = new DelegatedStreamTracker();
              io.opentelemetry.context.Context parentOtel =
                  tracer.resolveDelegatedToolParent(ctxView, callId);
              Span childSpan = startChildSpan(invocation, item, assignment, parentOtel);
              io.opentelemetry.context.Context childOtel = childSpan.storeInContext(parentOtel);
              AtomicBoolean spanEnded = new AtomicBoolean(false);
              Runnable flush = () -> flushThinking(invocation, item.id(), handle, tracker);
              return Mono.using(
                      () ->
                          readOnlyToolset.createChild(
                              invocation, item.id(), handle, tracker, childTimeout),
                      agent ->
                          driveStream(
                              invocation,
                              item,
                              assignment,
                              agent,
                              handle,
                              tracker,
                              childTimeout,
                              startedNanos,
                              childOtel,
                              flush),
                      agent -> {
                        activeRuns.unregister(item.id(), handle);
                        agent.close();
                      })
                  .onErrorResume(
                      error ->
                          Mono.fromCallable(
                                  () ->
                                      outcomeFinalizer.handleFailure(
                                          invocation,
                                          item,
                                          handle,
                                          tracker,
                                          startedNanos,
                                          error,
                                          flush))
                              .subscribeOn(agentBlockingScheduler))
                  .doOnSuccess(
                      done -> {
                        if (spanEnded.compareAndSet(false, true)) {
                          finishChildSpan(childSpan, done);
                          childSpan.end();
                        }
                      })
                  .doOnError(
                      error -> {
                        if (spanEnded.compareAndSet(false, true)) {
                          tracer.failSpan(childSpan, error);
                          childSpan.end();
                        }
                      })
                  .doOnCancel(
                      () -> {
                        if (spanEnded.compareAndSet(false, true)) {
                          tracer.finishSpan(
                              childSpan,
                              null,
                              AgentTracer.LEVEL_WARNING,
                              DelegatedOutcomeFinalizer.CANCELLED);
                          childSpan.end();
                        }
                      });
            })
        .subscribeOn(agentBlockingScheduler);
  }

  private Span startChildSpan(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      DelegatedAssignment assignment,
      io.opentelemetry.context.Context parentOtel) {
    String role = StringUtils.isNotBlank(item.role()) ? item.role().strip() : "worker";
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("child_id", item.id());
    metadata.put("task_id", invocation.lease().taskId());
    metadata.put("run_id", invocation.lease().runId());
    metadata.put("role", role);
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.subagent." + role)
            .observationType("agent")
            .input(assignment)
            .metadata(metadata)
            .build();
    return tracer.startSpan(traceRequest, parentOtel);
  }

  private void finishChildSpan(Span childSpan, DelegatedToolResultItem done) {
    if (done == null) {
      tracer.finishSpan(childSpan, null, AgentTracer.LEVEL_DEFAULT, null);
      return;
    }
    String level = AgentTracer.LEVEL_DEFAULT;
    if (DelegatedOutcomeFinalizer.FAILED.equals(done.status())) {
      level = AgentTracer.LEVEL_ERROR;
    } else if (DelegatedOutcomeFinalizer.CANCELLED.equals(done.status())) {
      level = AgentTracer.LEVEL_WARNING;
    }
    tracer.finishSpan(childSpan, done.summary(), level, done.errorCode());
  }

  private Mono<DelegatedToolResultItem> driveStream(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      DelegatedAssignment assignment,
      ReActAgent agent,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      Duration childTimeout,
      long startedNanos,
      io.opentelemetry.context.Context childOtel,
      Runnable flush) {
    String payload = JsonUtils.toJson(assignment);
    Msg userMsg = Msg.builder().role(MsgRole.USER).textContent(payload).build();
    RuntimeContext runtimeContext =
        RuntimeContext.builder().userId(invocation.lease().ownerId()).build();
    // 2. 直驱 ReActAgent.streamEvents，按单停信号中断子流并按步骤落库思考与工具进度；
    // 保留空上下文隔离的同时显式保留子 Span OTel Context，确保子模型与子工具正确挂接。
    Context isolatedWithTrace = tracer.isolatedReactorContext(childOtel);
    return agent
        .streamEvents(List.of(userMsg), runtimeContext)
        .subscribeOn(agentBlockingScheduler)
        .publishOn(agentBlockingScheduler, 1)
        .takeUntilOther(handle.signal())
        .doOnNext(event -> handleEvent(invocation, item.id(), handle, tracker, event))
        .then(
            Mono.fromCallable(
                    () ->
                        outcomeFinalizer.completeNormally(
                            invocation, item, handle, tracker, startedNanos, flush))
                .subscribeOn(agentBlockingScheduler))
        .timeout(childTimeout)
        .publishOn(agentBlockingScheduler)
        .contextWrite(ignored -> isolatedWithTrace);
  }

  private void handleEvent(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      AgentEvent event) {
    if (handle.isCancelled()) {
      return;
    }
    if (event instanceof ModelCallStartEvent) {
      flushThinking(invocation, childId, handle, tracker);
      int iteration = tracker.incrementIteration();
      safeRecordIteration(invocation.lease(), childId, iteration, "第 " + iteration + " 轮思考");
    } else if (event instanceof ThinkingBlockDeltaEvent thinking) {
      tracker.appendThinking(thinking.getDelta());
    } else if (event instanceof ThinkingBlockEndEvent
        || event instanceof ToolCallStartEvent
        || event instanceof TextBlockDeltaEvent) {
      flushThinking(invocation, childId, handle, tracker);
    } else if (event instanceof AgentResultEvent answer) {
      flushThinking(invocation, childId, handle, tracker);
      Object status = answer.getResult().getMetadata().get("openai.response.status");
      if (status != null && !"completed".equals(status)) {
        throw new IllegalStateException("Provider result is not completed");
      }
      tracker.recordFinalText(answer.getResult().getTextContent());
    } else if (event.getType() == AgentEventType.EXCEED_MAX_ITERS) {
      flushThinking(invocation, childId, handle, tracker);
      tracker.markExceededMaxIters();
    } else if (event.getType() == AgentEventType.ALL_TOOLS_DENIED
        || event.getType() == AgentEventType.REQUIRE_USER_CONFIRM
        || event.getType() == AgentEventType.REQUIRE_EXTERNAL_EXECUTION) {
      throw new IllegalStateException("Unsupported delegated execution event: " + event.getType());
    }
  }

  private void flushThinking(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker) {
    if (handle.isCancelled()) {
      tracker.drainThinking();
      return;
    }
    ThinkingSnapshot snapshot = tracker.drainThinking();
    if (snapshot == null) {
      return;
    }
    String scrubbed = TraceText.scrub(snapshot.text()).strip();
    if (scrubbed.isEmpty()) {
      return;
    }
    String singleLine = StringUtils.normalizeSpace(scrubbed);
    String detailSummary = TraceText.limit(singleLine, MAX_THINKING_SUMMARY_CHARS);
    int round = Math.max(1, tracker.currentIteration());
    try {
      tasks.recordThinkingStep(
          invocation.lease(),
          childId,
          "第 " + round + " 轮思考",
          detailSummary,
          scrubbed,
          snapshot.durationMs());
    } catch (BusinessException ignored) {
      if (DelegatedOutcomeFinalizer.isLeaseOrSessionLost(ignored)) {
        throw ignored;
      }
    }
  }

  private void safeRecordIteration(RunLease lease, String childId, int iteration, String activity) {
    try {
      tasks.recordIteration(lease, childId, iteration, activity);
    } catch (BusinessException error) {
      if (DelegatedOutcomeFinalizer.isLeaseOrSessionLost(error)) {
        throw error;
      }
    }
  }
}
