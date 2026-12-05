package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.OpenReferenceToolHandler;
import com.donts.backend.agent.application.execution.tool.SearchReferencesToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome;
import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.domain.task.model.DelegatedStepKind;
import com.donts.backend.agent.domain.task.model.DelegatedStepStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.delegation.ActiveDelegatedRunRegistry.ActiveRunHandle;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegatedFailureClassifier.ClassifiedFailure;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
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
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.permission.PermissionBehavior;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.permission.PermissionMode;
import io.agentscope.core.permission.PermissionRule;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.opentelemetry.api.trace.Span;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.util.context.Context;

/**
 * 以同一父运行内的原生 AgentScope {@link ReActAgent#streamEvents} 直驱有限并行只读子 Agent，
 * 完整记录按步轨迹、关联冻结材料、防静默截断引用与运行中单停控制。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class DelegateTasksTool {
  /** 父模型传入的子任务数组字段名。 */
  private static final String ASSIGNMENTS = "assignments";

  /** 单项分工的独立目标字段名。 */
  private static final String GOAL = "goal";

  /** 用户和父模型显式传递的背景材料字段名。 */
  private static final String CONTEXT = "context";

  /** 子 Agent 可选角色短标签字段名。 */
  private static final String ROLE = "role";

  /** 成功终态编码。 */
  private static final String SUCCEEDED = "succeeded";

  /** 失败终态编码。 */
  private static final String FAILED = "failed";

  /** 取消终态编码。 */
  private static final String CANCELLED = "cancelled";

  /** 运行中状态编码。 */
  private static final String RUNNING = "running";

  /** 单次调用最多并行委派三个独立子项。 */
  private static final int LIMIT = 3;

  /** 子任务目标字符上限。 */
  private static final int MAX_GOAL = 2000;

  /** 子任务可选背景材料字符上限。 */
  private static final int MAX_CONTEXT = 12000;

  /** 子任务可选角色短标签字符上限。 */
  private static final int MAX_ROLE = 40;

  /** 回传父模型与摘要展示的字符上限；超出后存入 ExecutionResults 并附 fullResultRef。 */
  private static final int MAX_SUMMARY = 4000;

  /** 单条思考步骤的 UTF-8 字节聚合上限（4KiB）。 */
  private static final int MAX_THINKING_BYTES = 4096;

  /** 子任务工具入参快照字符上限。 */
  private static final int MAX_STEP_INPUT_CHARS = 4096;

  /** 子任务工具输出预览字符上限。 */
  private static final int MAX_STEP_OUTPUT_CHARS = 1200;

  /** 子任务独立 ReAct 循环最大迭代轮次。 */
  private static final int CHILD_ITERATIONS = 12;

  /** 子任务动态超时下限（秒）。 */
  private static final long MIN_CHILD_TIMEOUT_SECONDS = 300L;

  /** 子任务动态超时封顶上限（秒）。 */
  private static final long MAX_CHILD_TIMEOUT_SECONDS = 600L;

  /** 允许在父能力快照交集内开放给子 Agent 的只读、零审批工具白名单。 */
  private static final List<String> ALLOWED_READ_TOOLS =
      List.of(
          AgentToolNames.SEARCH_KNOWLEDGE,
          AgentToolNames.READ_DOCUMENT,
          AgentToolNames.READ_CAPTURE,
          AgentToolNames.SEARCH_REFERENCES,
          AgentToolNames.OPEN_REFERENCE,
          AgentToolNames.READ_EXECUTION_RESULT);

  /** 允许传入分工对象的键集合。 */
  private static final Set<String> ASSIGNMENT_KEYS = Set.of(GOAL, CONTEXT, ROLE);

  /** 子任务准入、轨迹落库与终态存储端口。 */
  private final DelegatedTaskStore tasks;

  /** 本人知识检索与冻结文档读取工具。 */
  private final KnowledgeTools knowledge;

  /** 本人收集卡片只读冻结工具（仅取 read_capture，绝不暴露写入）。 */
  private final CaptureTools captures;

  /** 会话引用只读检索处理器。 */
  private final SearchReferencesToolHandler searchReferences;

  /** 会话引用只读打开处理器。 */
  private final OpenReferenceToolHandler openReference;

  /** 历史被折叠执行结果的只读恢复工具。 */
  private final ResultReadTool resultReadTool;

  /** 超长子任务产出的完整正文持久化入口。 */
  private final ExecutionResults executionResults;

  /** 父任务的工具调用总预算端口。 */
  private final TaskBudgetStore budgets;

  /** 确保子任务仍归属当前活跃父运行租约。 */
  private final TaskFence fence;

  /** 进程内活跃子任务单停信号注册表。 */
  private final ActiveDelegatedRunRegistry activeRuns;

  /** 隔离 PostgreSQL 与工具阻塞 I/O 的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  /**
   * 使用默认模型执行选项构造父模型可调用的并行委派工具。
   *
   * @param lease 当前父运行租约
   * @param snapshot 冻结的能力快照
   * @param control 父运行取消与截止控制
   * @param model 共享父预算的派生模型实例
   * @return AgentScope 工具定义
   */
  public AgentTool tool(
      RunLease lease, CapabilitySnapshot snapshot, RunControl control, Model model) {
    return tool(lease, snapshot, control, model, ModelExecutionOptions.defaults());
  }

  /**
   * 构造父模型可调用的并行委派工具，并透传当前模型执行超时选项以计算子任务动态超时边界。
   *
   * @param lease 当前父运行租约
   * @param snapshot 冻结的能力快照
   * @param control 父运行取消与截止控制
   * @param model 共享父预算的派生模型实例
   * @param modelOptions 当前预算周期的模型执行选项
   * @return AgentScope 工具定义
   */
  public AgentTool tool(
      RunLease lease,
      CapabilitySnapshot snapshot,
      RunControl control,
      Model model,
      ModelExecutionOptions modelOptions) {
    ModelExecutionOptions resolvedOptions =
        modelOptions == null ? ModelExecutionOptions.defaults() : modelOptions;
    Invocation invocation = new Invocation(lease, snapshot, control, model, resolvedOptions);
    Map<String, Object> item =
        ToolSchemas.object(
            Map.of(
                GOAL,
                ToolSchemas.described(ToolSchemas.stringRange(1, MAX_GOAL), "独立目标和期望回传的依据或草稿"),
                ROLE,
                ToolSchemas.described(
                    ToolSchemas.stringRange(1, MAX_ROLE), "可选子 Agent 角色短标签（如 知识调研、协议对照、内容审阅）"),
                CONTEXT,
                ToolSchemas.described(ToolSchemas.stringMax(MAX_CONTEXT), "为完成该目标所需的背景材料")),
            List.of(GOAL));
    Map<String, Object> schema =
        ToolSchemas.object(
            Map.of(ASSIGNMENTS, ToolSchemas.arrayRange(item, 1, LIMIT)), List.of(ASSIGNMENTS));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.DELEGATE_TASKS)
            .description(
                "并行委派 1～3 项互不依赖的只读分析、调研或草拟工作。子 Agent 仅可读取本人知识库、收集与会话引用，无外网、执行、写入、外部连接或再委派权限。返回后核对每项状态、errorCode 与依据，若 truncated 为真可用 read_execution_result 读取 fullResultRef。")
            .inputSchema(schema);
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
        return Mono.defer(() -> execute(invocation, call)).subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private Mono<ToolResultBlock> execute(Invocation invocation, ToolCallParam call) {
    ensureActive(invocation);
    List<DelegatedAssignment> input = decode(call.getInput());
    String callId = call.getToolUseBlock().getId();
    DelegatedTaskBatch batch = tasks.start(invocation.lease(), callId, input);
    if (!batch.started()) {
      List<DelegatedToolResultItem> replayed =
          batch.tasks().stream()
              .map(
                  view -> {
                    String ref =
                        view.truncated()
                            ? tasks.fullResultRef(invocation.lease(), view.id()).orElse(null)
                            : null;
                    return DelegatedToolResultItem.from(view, ref);
                  })
              .toList();
      return Mono.just(result(callId, replayed));
    }
    List<DelegatedTaskView> admitted = batch.tasks();
    return Flux.range(0, admitted.size())
        .flatMapSequential(
            index -> {
              DelegatedTaskView item = admitted.get(index);
              if (!RUNNING.equals(item.status())) {
                String ref =
                    item.truncated()
                        ? tasks.fullResultRef(invocation.lease(), item.id()).orElse(null)
                        : null;
                return Mono.just(DelegatedToolResultItem.from(item, ref));
              }
              return run(invocation, callId, item, input.get(index));
            },
            LIMIT)
        .collectList()
        .map(done -> result(callId, done));
  }

  private Mono<DelegatedToolResultItem> run(
      Invocation invocation,
      String callId,
      DelegatedTaskView item,
      DelegatedAssignment assignment) {
    return Mono.deferContextual(
            ctxView -> {
              // 1. 核验父运行仍存活，注册进程内单停句柄并计算本次子任务的动态超时上限。
              ensureActive(invocation);
              long startedNanos = System.nanoTime();
              Duration childTimeout = timeout(invocation.control(), invocation.modelOptions());
              ActiveRunHandle handle = activeRuns.register(item.id());
              StreamTracker tracker = new StreamTracker();
              io.opentelemetry.context.Context parentOtel =
                  tracer.resolveDelegatedToolParent(ctxView, callId);
              Span childSpan = startChildSpan(invocation, item, assignment, parentOtel);
              io.opentelemetry.context.Context childOtel = childSpan.storeInContext(parentOtel);
              AtomicBoolean spanEnded = new AtomicBoolean(false);
              return Mono.using(
                      () -> createChild(invocation, item.id(), handle, tracker, childTimeout),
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
                              childOtel),
                      agent -> {
                        activeRuns.unregister(item.id(), handle);
                        agent.close();
                      })
                  .onErrorResume(
                      error ->
                          Mono.fromCallable(
                                  () ->
                                      handleFailure(
                                          invocation, item, handle, tracker, startedNanos, error))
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
                              childSpan, null, AgentTracer.LEVEL_WARNING, "cancelled");
                          childSpan.end();
                        }
                      });
            })
        .subscribeOn(agentBlockingScheduler);
  }

  private Span startChildSpan(
      Invocation invocation,
      DelegatedTaskView item,
      DelegatedAssignment assignment,
      io.opentelemetry.context.Context parentOtel) {
    String role = item.role() != null && !item.role().isBlank() ? item.role().strip() : "worker";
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
    String level =
        FAILED.equals(done.status())
            ? AgentTracer.LEVEL_ERROR
            : CANCELLED.equals(done.status())
                ? AgentTracer.LEVEL_WARNING
                : AgentTracer.LEVEL_DEFAULT;
    tracer.finishSpan(childSpan, done.summary(), level, done.errorCode());
  }

  private Mono<DelegatedToolResultItem> driveStream(
      Invocation invocation,
      DelegatedTaskView item,
      DelegatedAssignment assignment,
      ReActAgent agent,
      ActiveRunHandle handle,
      StreamTracker tracker,
      Duration childTimeout,
      long startedNanos,
      io.opentelemetry.context.Context childOtel) {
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
                    () -> completeNormally(invocation, item, handle, tracker, startedNanos))
                .subscribeOn(agentBlockingScheduler))
        .timeout(childTimeout)
        .publishOn(agentBlockingScheduler)
        .contextWrite(ignored -> isolatedWithTrace);
  }

  private void handleEvent(
      Invocation invocation,
      String childId,
      ActiveRunHandle handle,
      StreamTracker tracker,
      AgentEvent event) {
    if (handle.isCancelled()) {
      return;
    }
    if (event instanceof ModelCallStartEvent) {
      flushThinking(invocation, childId, handle, tracker);
      int iteration = tracker.iteration.incrementAndGet();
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
      tracker.finalText.set(answer.getResult().getTextContent());
    } else if (event.getType() == AgentEventType.EXCEED_MAX_ITERS) {
      flushThinking(invocation, childId, handle, tracker);
      tracker.exceededMaxIters.set(true);
    } else if (event.getType() == AgentEventType.ALL_TOOLS_DENIED
        || event.getType() == AgentEventType.REQUIRE_USER_CONFIRM
        || event.getType() == AgentEventType.REQUIRE_EXTERNAL_EXECUTION) {
      throw new IllegalStateException("Unsupported delegated execution event: " + event.getType());
    }
  }

  private DelegatedToolResultItem completeNormally(
      Invocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      StreamTracker tracker,
      long startedNanos) {
    long durationMs = elapsedMillis(startedNanos);
    flushThinking(invocation, item.id(), handle, tracker);
    if (handle.isCancelled()) {
      log.warn(
          "派生子任务已被用户手动停止：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.CANCELLED_BY_USER.getCode(),
          durationMs);
      return resolveUserCancelled(invocation, item);
    }
    ensureActive(invocation);
    if (tracker.budgetExhausted.get()) {
      String message = "父任务本轮可用预算已耗尽，子任务提前停止。";
      log.warn(
          "派生子任务因预算耗尽终止：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.BUDGET_EXHAUSTED.getCode(),
          durationMs);
      return finishFailed(
          invocation,
          item,
          handle,
          DelegatedErrorCode.BUDGET_EXHAUSTED,
          message,
          "budget_exhausted: tool_budget_exhausted",
          durationMs);
    }
    if (tracker.exceededMaxIters.get()) {
      String message = "子任务已达到最大 " + CHILD_ITERATIONS + " 轮迭代上限，仍未收敛出最终结论。";
      log.warn(
          "派生子任务达到最大迭代轮次：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.MAX_ITERATIONS.getCode(),
          durationMs);
      return finishFailed(
          invocation,
          item,
          handle,
          DelegatedErrorCode.MAX_ITERATIONS,
          message,
          "max_iterations: limit=" + CHILD_ITERATIONS,
          durationMs);
    }
    String rawText = tracker.finalText.get();
    if (rawText == null || rawText.isBlank() || "(No response)".equals(rawText.strip())) {
      String message = "子任务执行结束但未产出有效正文结果。";
      log.warn(
          "派生子任务未产出有效结果：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.EMPTY_RESULT.getCode(),
          durationMs);
      return finishFailed(
          invocation,
          item,
          handle,
          DelegatedErrorCode.EMPTY_RESULT,
          message,
          "empty_result: blank_final_output",
          durationMs);
    }
    return finishSucceeded(invocation, item, handle, rawText.strip(), durationMs);
  }

  private DelegatedToolResultItem finishSucceeded(
      Invocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      String fullText,
      long durationMs) {
    int fullChars = fullText.codePointCount(0, fullText.length());
    boolean truncated = fullChars > MAX_SUMMARY;
    String summary =
        truncated ? fullText.substring(0, fullText.offsetByCodePoints(0, MAX_SUMMARY)) : fullText;
    String fullResultRef =
        truncated ? storeFullOutput(invocation.lease(), item.id(), fullText) : null;
    DelegatedTaskOutcome outcome =
        DelegatedTaskOutcome.builder()
            .status(SUCCEEDED)
            .summary(summary)
            .truncated(truncated)
            .fullResultRef(fullResultRef)
            .fullResultChars(fullChars)
            .durationMs(durationMs)
            .build();
    DelegatedTaskView saved = finishSafely(invocation, item, handle, outcome);
    String returnedRef = SUCCEEDED.equals(saved.status()) ? fullResultRef : null;
    return DelegatedToolResultItem.from(saved, returnedRef);
  }

  private DelegatedToolResultItem handleFailure(
      Invocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      StreamTracker tracker,
      long startedNanos,
      Throwable error) {
    long durationMs = elapsedMillis(startedNanos);
    if (handle.isCancelled()) {
      log.warn(
          "派生子任务在运行中被用户单停：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.CANCELLED_BY_USER.getCode(),
          durationMs);
      return resolveUserCancelled(invocation, item);
    }
    ensureActive(invocation);
    if (isLeaseOrSessionLost(error)) {
      throw (RuntimeException) error;
    }
    flushThinking(invocation, item.id(), handle, tracker);
    ClassifiedFailure classified =
        DelegatedFailureClassifier.classify(error, tracker.budgetExhausted.get());
    log.warn(
        "派生子任务执行失败：taskId={}, childId={}, errorCode={}, durationMs={}",
        invocation.lease().taskId(),
        item.id(),
        classified.code().getCode(),
        durationMs,
        error);
    return finishFailed(
        invocation,
        item,
        handle,
        classified.code(),
        classified.userMessage(),
        classified.diagnostic(),
        durationMs);
  }

  private DelegatedToolResultItem finishFailed(
      Invocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      DelegatedErrorCode code,
      String userMessage,
      String diagnostic,
      long durationMs) {
    DelegatedTaskOutcome outcome =
        DelegatedTaskOutcome.builder()
            .status(FAILED)
            .summary(userMessage)
            .errorCode(code.getCode())
            .errorMessage(userMessage)
            .errorDiagnostic(diagnostic)
            .truncated(false)
            .fullResultRef(null)
            .fullResultChars(null)
            .durationMs(durationMs)
            .build();
    DelegatedTaskView saved = finishSafely(invocation, item, handle, outcome);
    return DelegatedToolResultItem.from(saved, null);
  }

  private DelegatedTaskView finishSafely(
      Invocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      DelegatedTaskOutcome outcome) {
    ensureActive(invocation);
    try {
      return tasks.finish(invocation.lease(), item.id(), outcome);
    } catch (BusinessException conflict) {
      if (conflict.getCode() == ErrorCode.OPERATION_CONFLICT) {
        Optional<DelegatedTaskView> current = tasks.findCurrent(invocation.lease(), item.id());
        if (current.isPresent()
            && CANCELLED.equals(current.get().status())
            && (handle.isCancelled()
                || DelegatedErrorCode.CANCELLED_BY_USER
                    .getCode()
                    .equals(current.get().errorCode()))) {
          return current.get();
        }
      }
      throw conflict;
    }
  }

  private DelegatedToolResultItem resolveUserCancelled(
      Invocation invocation, DelegatedTaskView item) {
    DelegatedTaskView view =
        tasks
            .findCurrent(invocation.lease(), item.id())
            .orElseGet(
                () ->
                    item.toBuilder()
                        .status(CANCELLED)
                        .currentActivity(null)
                        .errorCode(DelegatedErrorCode.CANCELLED_BY_USER.getCode())
                        .errorMessage("已由用户手动停止该子任务。")
                        .summary("已由用户手动停止该子任务。")
                        .build());
    return DelegatedToolResultItem.from(view, null);
  }

  private String storeFullOutput(RunLease lease, String childId, String fullText) {
    if (executionResults == null) {
      return null;
    }
    try {
      return executionResults.store(lease, "delegated:" + childId, fullText);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.DEPENDENCY_UNAVAILABLE
          || failure.getCode() == ErrorCode.PAYLOAD_TOO_LARGE) {
        log.warn(
            "保存超长子任务全文至 ExecutionResults 受阻，将仅保留前 4000 字摘要：taskId={}, childId={}, code={}",
            lease.taskId(),
            childId,
            failure.getCode().getCode());
        return null;
      }
      throw failure;
    }
  }

  private ReActAgent createChild(
      Invocation invocation,
      String childId,
      ActiveRunHandle handle,
      StreamTracker tracker,
      Duration childTimeout) {
    Toolkit toolkit = new Toolkit();
    Map<String, AgentTool> candidates = buildReadOnlyCandidates(invocation, childId, handle);
    PermissionContextState.Builder permissions =
        PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String name : ALLOWED_READ_TOOLS) {
      AgentTool source = candidates.get(name);
      if (invocation.snapshot().toolNames().contains(name) && source != null) {
        AgentTool metered = meteredRead(invocation, childId, handle, tracker, source);
        toolkit.registerTool(metered);
        PermissionRule rule =
            new PermissionRule(name, null, PermissionBehavior.ALLOW, "delegation");
        permissions.addAllowRule(name, rule);
      }
    }
    PermissionContextState permissionContext = permissions.build();
    Duration singleRequestTimeout = resolveRequestDeadline(invocation, childTimeout);
    ExecutionConfig modelExecution =
        ExecutionConfig.builder().maxAttempts(1).timeout(singleRequestTimeout).build();
    ReActAgent.Builder childBuilder =
        ReActAgent.builder()
            .name("DontsKbDelegate")
            .model(childModel(invocation, handle))
            .sysPrompt(AgentPrompt.DELEGATED_TASK.text())
            .toolkit(toolkit)
            .permissionContext(permissionContext)
            .modelExecutionConfig(modelExecution)
            .maxIters(CHILD_ITERATIONS)
            .stateStore(new InMemoryAgentStateStore());
    LangfuseAgentMiddleware tracing = tracer.middleware("DontsKbDelegate");
    if (tracing != null) {
      childBuilder.middleware(tracing);
    }
    return childBuilder.build();
  }

  private Map<String, AgentTool> buildReadOnlyCandidates(
      Invocation invocation, String childId, ActiveRunHandle handle) {
    Map<String, AgentTool> candidates = new LinkedHashMap<>();
    RunLease lease = invocation.lease();
    if (knowledge != null) {
      Toolkit knowledgeToolkit = knowledge.toolkit(lease);
      putIfPresent(candidates, knowledgeToolkit, AgentToolNames.SEARCH_KNOWLEDGE);
      putIfPresent(candidates, knowledgeToolkit, AgentToolNames.READ_DOCUMENT);
    }
    if (captures != null) {
      Toolkit captureToolkit = captures.toolkit(lease);
      putIfPresent(candidates, captureToolkit, AgentToolNames.READ_CAPTURE);
    }
    if (searchReferences != null) {
      AgentTool searchTool = wrapReadOnlyHandler(invocation, childId, handle, searchReferences);
      candidates.put(searchReferences.name(), searchTool);
    }
    if (openReference != null) {
      AgentTool openTool = wrapReadOnlyHandler(invocation, childId, handle, openReference);
      candidates.put(openReference.name(), openTool);
    }
    if (resultReadTool != null) {
      Toolkit readerToolkit = resultReadTool.toolkit(lease);
      putIfPresent(candidates, readerToolkit, AgentToolNames.READ_EXECUTION_RESULT);
    }
    return candidates;
  }

  private static void putIfPresent(Map<String, AgentTool> target, Toolkit source, String toolName) {
    AgentTool tool = source.getTool(toolName);
    if (tool != null) {
      target.put(toolName, tool);
    }
  }

  private <I, O> AgentTool wrapReadOnlyHandler(
      Invocation invocation, String childId, ActiveRunHandle handle, ToolHandler<I, O> handler) {
    Map<String, Object> jsonSchema = handler.schema(false).jsonSchema();
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(handler.name())
            .description(handler.description())
            .readOnly(true)
            .concurrencySafe(handler.concurrencySafe())
            .inputSchema(jsonSchema);
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.fromCallable(
                () -> invokeReadOnlyHandler(invocation, childId, handle, handler, param))
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private <I, O> ToolResultBlock invokeReadOnlyHandler(
      Invocation invocation,
      String childId,
      ActiveRunHandle handle,
      ToolHandler<I, O> handler,
      ToolCallParam param) {
    ToolUseBlock useBlock = param.getToolUseBlock();
    String rawCallId = useBlock == null ? UUID.randomUUID().toString() : useBlock.getId();
    Map<String, Object> safeArgs = param.getInput() == null ? Map.of() : param.getInput();
    I decoded;
    try {
      decoded = handler.schema(false).decode(safeArgs);
    } catch (BusinessException | IllegalArgumentException invalid) {
      return ToolResultBlock.error("invalid_tool_arguments")
          .withIdAndName(rawCallId, handler.name());
    }
    String inputHash = ContentDigests.sha256(JsonUtils.toCanonicalJson(safeArgs));
    ToolCall call =
        ToolCall.builder()
            .lease(invocation.lease())
            .callId(childId + ":" + rawCallId)
            .toolName(handler.name())
            .inputHash(inputHash)
            .sandboxFiles(null)
            .deadline(invocation.control().deadline())
            .active(() -> !handle.isCancelled() && invocation.control().keepRunning())
            .build();
    ToolOutcome<O> outcome = handler.invoke(decoded, call);
    return toToolResult(rawCallId, handler.name(), outcome);
  }

  private static ToolResultBlock toToolResult(
      String callId, String toolName, ToolOutcome<?> outcome) {
    if (outcome instanceof ToolOutcome.Succeeded<?> ok) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put("status", "ok");
      if (ok.summary() != null) {
        body.put("summary", ok.summary());
      }
      body.put("data", ok.value());
      if (!ok.metadata().isEmpty()) {
        body.put("metadata", ok.metadata());
      }
      String json = JsonUtils.toJson(body);
      if (ok.value() instanceof OpenReferenceResult ref && ref.image() != null) {
        TextBlock description = TextBlock.builder().text(json).build();
        return ToolResultBlock.of(List.of(description, OutputInputMessages.imageBlock(ref.image())))
            .withIdAndName(callId, toolName);
      }
      return ToolResultBlock.text(json).withIdAndName(callId, toolName);
    }
    if (outcome instanceof ToolOutcome.Failed<?> failed) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put("status", "error");
      body.put("category", failed.category().getCode());
      body.put("code", failed.code());
      body.put("diagnostic", failed.diagnostic());
      body.put("retryable", failed.retryable());
      if (failed.suggestedAction() != null) {
        body.put("suggestedAction", failed.suggestedAction());
      }
      return ToolResultBlock.text(JsonUtils.toJson(body))
          .withState(ToolResultState.ERROR)
          .withIdAndName(callId, toolName);
    }
    return ToolResultBlock.error("unsupported_delegated_outcome").withIdAndName(callId, toolName);
  }

  private Model childModel(Invocation invocation, ActiveRunHandle handle) {
    return new Model() {
      @Override
      public String getModelName() {
        return invocation.model().getModelName();
      }

      @Override
      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        return Flux.defer(
                () -> {
                  ensureActive(invocation);
                  if (handle.isCancelled()) {
                    return Flux.error(new CancellationException("delegated_cancelled_by_user"));
                  }
                  return invocation.model().stream(messages, tools, options);
                })
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private AgentTool meteredRead(
      Invocation invocation,
      String childId,
      ActiveRunHandle handle,
      StreamTracker tracker,
      AgentTool source) {
    String toolName = source.getName();
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(toolName)
            .description(source.getDescription())
            .readOnly(true)
            .inputSchema(source.getParameters());
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.defer(
                () -> executeMeteredTool(invocation, childId, handle, tracker, source, param))
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private Mono<ToolResultBlock> executeMeteredTool(
      Invocation invocation,
      String childId,
      ActiveRunHandle handle,
      StreamTracker tracker,
      AgentTool source,
      ToolCallParam param) {
    String toolName = source.getName();
    RunLease lease = invocation.lease();
    ensureActive(invocation);
    if (handle.isCancelled()) {
      return Mono.error(new CancellationException("delegated_cancelled_by_user"));
    }
    Map<String, Object> safeInput = param.getInput() == null ? Map.of() : param.getInput();
    String toolCallId =
        param.getToolUseBlock() == null
            ? UUID.randomUUID().toString()
            : param.getToolUseBlock().getId();
    String childCall = childId + ":" + toolCallId;
    String hash = ContentDigests.sha256(JsonUtils.toCanonicalJson(safeInput));
    String title = resolveToolTitle(toolName);
    Object cleanedInput = TraceText.clean(safeInput);
    String inputJson =
        TraceText.limit(TraceText.scrub(JsonUtils.toJson(cleanedInput)), MAX_STEP_INPUT_CHARS);
    String inputPreview = ToolTracePreview.inputPreview(toolName, cleanedInput);
    String activity =
        inputPreview.isEmpty() ? title : TraceText.limit(title + "：" + inputPreview, 200);
    DelegatedTaskStepView step =
        safeRecordStepStart(
            lease,
            childId,
            DelegatedStepKind.TOOL_CALL.getCode(),
            title,
            inputPreview.isEmpty() ? null : inputPreview,
            inputJson,
            activity);
    long startedNanos = System.nanoTime();
    try {
      budgets.reserveTool(lease, toolName, childCall, hash, false, false);
    } catch (BusinessException failure) {
      long durationMs = elapsedMillis(startedNanos);
      if (failure.getCode() == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
        tracker.budgetExhausted.set(true);
      }
      if (step != null) {
        safeFinishStep(
            lease,
            childId,
            step.id(),
            DelegatedStepStatus.FAILED.getCode(),
            null,
            failure.getCode().getDesc(),
            null,
            durationMs,
            null);
      }
      return Mono.error(failure);
    }
    return Mono.defer(() -> source.callAsync(param))
        .publishOn(agentBlockingScheduler)
        .doOnSuccess(
            block -> {
              if (step == null || handle.isCancelled()) {
                return;
              }
              long durationMs = elapsedMillis(startedNanos);
              String rawOutput = extractTextOutput(block);
              boolean isError = block == null || block.getState() == ToolResultState.ERROR;
              String stepStatus =
                  isError
                      ? DelegatedStepStatus.FAILED.getCode()
                      : DelegatedStepStatus.COMPLETED.getCode();
              String materialId = isError ? null : extractMaterialId(toolName, rawOutput);
              String outputPreview = buildOutputPreview(rawOutput, isError);
              safeFinishStep(
                  lease,
                  childId,
                  step.id(),
                  stepStatus,
                  null,
                  outputPreview,
                  materialId,
                  durationMs,
                  "正在整理工具结果");
            })
        .doOnError(
            error -> {
              if (step == null || handle.isCancelled()) {
                return;
              }
              long durationMs = elapsedMillis(startedNanos);
              String safeDiag =
                  TraceText.limit(TraceText.scrub(error.getClass().getSimpleName()), 200);
              safeFinishStep(
                  lease,
                  childId,
                  step.id(),
                  DelegatedStepStatus.FAILED.getCode(),
                  null,
                  safeDiag,
                  null,
                  durationMs,
                  null);
            });
  }

  private void flushThinking(
      Invocation invocation, String childId, ActiveRunHandle handle, StreamTracker tracker) {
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
    String singleLine = scrubbed.replaceAll("\\s+", " ").strip();
    String detailSummary = TraceText.limit(singleLine, 180);
    int round = Math.max(1, tracker.iteration.get());
    try {
      tasks.recordThinkingStep(
          invocation.lease(),
          childId,
          "第 " + round + " 轮思考",
          detailSummary,
          scrubbed,
          snapshot.durationMs());
    } catch (BusinessException ignored) {
      if (isLeaseOrSessionLost(ignored)) {
        throw ignored;
      }
    }
  }

  private void safeRecordIteration(RunLease lease, String childId, int iteration, String activity) {
    try {
      tasks.recordIteration(lease, childId, iteration, activity);
    } catch (BusinessException error) {
      if (isLeaseOrSessionLost(error)) {
        throw error;
      }
    }
  }

  private DelegatedTaskStepView safeRecordStepStart(
      RunLease lease,
      String childId,
      String kind,
      String title,
      String detailSummary,
      String inputJson,
      String activity) {
    try {
      return tasks.recordStepStart(lease, childId, kind, title, detailSummary, inputJson, activity);
    } catch (BusinessException error) {
      if (isLeaseOrSessionLost(error)) {
        throw error;
      }
      return null;
    }
  }

  private void safeFinishStep(
      RunLease lease,
      String childId,
      String stepId,
      String status,
      String detailSummary,
      String outputPreview,
      String materialId,
      Long durationMs,
      String nextActivity) {
    try {
      tasks.finishStep(
          lease,
          childId,
          stepId,
          status,
          detailSummary,
          outputPreview,
          materialId,
          durationMs,
          nextActivity);
    } catch (BusinessException ignored) {
      /* 单步轨迹收尾遇到租约失活或并发取消时不掩盖主执行结果或异常。 */
    }
  }

  private void ensureActive(Invocation invocation) {
    RunControl control = invocation.control();
    if (!control.keepRunning() || expired(control)) {
      throw new CancellationException();
    }
    fence.assertActive(invocation.lease());
  }

  private Duration resolveRequestDeadline(Invocation invocation, Duration childTimeout) {
    ModelExecutionOptions options = invocation.modelOptions();
    Duration configured = Duration.ofSeconds(options.requestTimeoutSeconds());
    ExecutionBudgetRemaining remaining = budgets.remaining(invocation.lease());
    if (remaining != null && remaining.activeMillis() >= ModelExecutionOptions.MIN_ACTIVE_MILLIS) {
      configured = options.requestDeadline(remaining.activeMillis());
    } else if (remaining != null && remaining.activeMillis() > 0) {
      configured = Duration.ofMillis(remaining.activeMillis());
    }
    return configured.compareTo(childTimeout) < 0 ? configured : childTimeout;
  }

  private static boolean expired(RunControl control) {
    Instant deadline = control.deadline();
    return deadline != null && !deadline.isAfter(Instant.now());
  }

  static Duration timeout(RunControl control, ModelExecutionOptions modelOptions) {
    ModelExecutionOptions options =
        modelOptions == null ? ModelExecutionOptions.defaults() : modelOptions;
    long desiredSeconds =
        Math.min(
            MAX_CHILD_TIMEOUT_SECONDS,
            Math.max(MIN_CHILD_TIMEOUT_SECONDS, options.requestTimeoutSeconds() * 2L));
    Duration desired = Duration.ofSeconds(desiredSeconds);
    Instant deadline = control == null ? null : control.deadline();
    if (deadline == null) {
      return desired;
    }
    Duration remaining = Duration.between(Instant.now(), deadline);
    if (remaining.isZero() || remaining.isNegative()) {
      return Duration.ofMillis(1);
    }
    return remaining.compareTo(desired) < 0 ? remaining : desired;
  }

  private static boolean isLeaseOrSessionLost(Throwable error) {
    return error instanceof BusinessException business
        && (business.getCode() == ErrorCode.AGENT_LEASE_LOST
            || business.getCode() == ErrorCode.UNAUTHENTICATED);
  }

  private static long elapsedMillis(long startedNanos) {
    return Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos));
  }

  private static String resolveToolTitle(String toolName) {
    return com.donts.backend.agent.infrastructure.engine.AgentTool.find(toolName)
        .map(com.donts.backend.agent.infrastructure.engine.AgentTool::getDesc)
        .orElse(toolName);
  }

  private static String extractTextOutput(ToolResultBlock block) {
    if (block == null || block.getOutput() == null) {
      return "";
    }
    return block.getOutput().stream()
        .filter(TextBlock.class::isInstance)
        .map(TextBlock.class::cast)
        .map(TextBlock::getText)
        .filter(text -> text != null && !text.isBlank())
        .findFirst()
        .orElse("");
  }

  private static String buildOutputPreview(String rawOutput, boolean isError) {
    if (rawOutput == null || rawOutput.isBlank()) {
      return null;
    }
    String preview = ToolTracePreview.outputPreview(rawOutput);
    if (!preview.isEmpty()) {
      return preview;
    }
    String scrubbed = isError ? TraceText.scrub(rawOutput) : TraceText.output(rawOutput);
    String limited = TraceText.limit(scrubbed.strip(), MAX_STEP_OUTPUT_CHARS);
    return limited.isEmpty() ? null : limited;
  }

  static String extractMaterialId(String toolName, String rawOutput) {
    if (rawOutput == null || rawOutput.isBlank()) {
      return null;
    }
    if (!AgentToolNames.READ_DOCUMENT.equals(toolName)
        && !AgentToolNames.READ_CAPTURE.equals(toolName)
        && !AgentToolNames.OPEN_REFERENCE.equals(toolName)) {
      return null;
    }
    try {
      Object parsed = JsonUtils.fromJson(rawOutput, Object.class);
      if (!(parsed instanceof Map<?, ?> map)) {
        return null;
      }
      Object candidate = null;
      if (map.get("material") instanceof Map<?, ?> material) {
        candidate = material.get("id");
      } else if (map.get("data") instanceof Map<?, ?> data
          && data.get("ref") instanceof Map<?, ?> ref) {
        candidate = ref.get("materialId");
      } else if (map.get("ref") instanceof Map<?, ?> ref) {
        candidate = ref.get("materialId");
      }
      if (candidate instanceof String id && id.length() == 36) {
        UUID.fromString(id);
        return id;
      }
    } catch (RuntimeException ignored) {
      return null;
    }
    return null;
  }

  private static ToolResultBlock result(String id, List<DelegatedToolResultItem> tasks) {
    return ToolResultBlock.text(JsonUtils.toJson(tasks))
        .withIdAndName(id, AgentToolNames.DELEGATE_TASKS);
  }

  private static List<DelegatedAssignment> decode(Map<String, Object> input) {
    if (input == null
        || !input.keySet().equals(Set.of(ASSIGNMENTS))
        || !(input.get(ASSIGNMENTS) instanceof List<?> items)
        || items.isEmpty()
        || items.size() > LIMIT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return items.stream().map(DelegateTasksTool::assignment).toList();
  }

  private static DelegatedAssignment assignment(Object item) {
    if (!(item instanceof Map<?, ?> map)
        || !ASSIGNMENT_KEYS.containsAll(map.keySet())
        || !(map.get(GOAL) instanceof String goal)
        || goal.isBlank()
        || goal.codePointCount(0, goal.length()) > MAX_GOAL) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object rawContext = map.get(CONTEXT);
    if (rawContext != null
        && (!(rawContext instanceof String context)
            || context.codePointCount(0, context.length()) > MAX_CONTEXT)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object rawRole = map.get(ROLE);
    if (rawRole != null
        && (!(rawRole instanceof String role)
            || role.isBlank()
            || role.codePointCount(0, role.length()) > MAX_ROLE)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalizedContext = rawContext == null ? null : ((String) rawContext).strip();
    String normalizedRole = rawRole == null ? null : ((String) rawRole).strip();
    return new DelegatedAssignment(goal.strip(), normalizedContext, normalizedRole);
  }

  /**
   * 单次委派工具调用绑定的不可变父上下文。
   *
   * @param lease 父运行租约
   * @param snapshot 父任务冻结的工具能力快照
   * @param control 父取消与截止时刻控制
   * @param model 共享父预算的派生模型
   * @param modelOptions 本轮模型请求超时选项
   */
  private record Invocation(
      RunLease lease,
      CapabilitySnapshot snapshot,
      RunControl control,
      Model model,
      ModelExecutionOptions modelOptions) {}

  /**
   * 单段思考块落库快照。
   *
   * @param text 已按 4KiB UTF-8 字节截断的思考文本
   * @param durationMs 该段思考耗时（毫秒）
   */
  private record ThinkingSnapshot(String text, long durationMs) {}

  /**
   * 单个子任务事件流内的有界思考聚合与状态追踪器。
   */
  private static final class StreamTracker {
    /** 已开始的模型迭代轮次计数。 */
    private final AtomicInteger iteration = new AtomicInteger(0);

    /** 模型最终答复正文。 */
    private final AtomicReference<String> finalText = new AtomicReference<>();

    /** 是否收到 SDK 超过最大迭代上限事件。 */
    private final AtomicBoolean exceededMaxIters = new AtomicBoolean(false);

    /** 是否已触发父任务工具预算耗尽。 */
    private final AtomicBoolean budgetExhausted = new AtomicBoolean(false);

    /** 当前未刷盘的思考块聚合缓冲（受 4KiB UTF-8 上限约束）。 */
    private final StringBuilder thinkingBuffer = new StringBuilder();

    /** 当前思考块累计 UTF-8 字节数。 */
    private int thinkingBytes;

    /** 当前思考块首个增量到达时的纳秒时刻。 */
    private final AtomicLong thinkingStartedNanos = new AtomicLong(0L);

    synchronized void appendThinking(String delta) {
      if (delta == null || delta.isEmpty() || thinkingBytes >= MAX_THINKING_BYTES) {
        return;
      }
      if (thinkingStartedNanos.get() == 0L) {
        thinkingStartedNanos.set(System.nanoTime());
      }
      int remaining = MAX_THINKING_BYTES - thinkingBytes;
      byte[] bytes = delta.getBytes(StandardCharsets.UTF_8);
      if (bytes.length <= remaining) {
        thinkingBuffer.append(delta);
        thinkingBytes += bytes.length;
        return;
      }
      int cut = remaining;
      while (cut > 0 && cut < bytes.length && (bytes[cut] & 0xc0) == 0x80) {
        cut--;
      }
      if (cut > 0) {
        thinkingBuffer.append(new String(bytes, 0, cut, StandardCharsets.UTF_8));
        thinkingBytes += cut;
      }
    }

    synchronized ThinkingSnapshot drainThinking() {
      if (thinkingBuffer.isEmpty()) {
        return null;
      }
      String text = thinkingBuffer.toString();
      long started = thinkingStartedNanos.getAndSet(0L);
      long durationMs =
          started == 0L
              ? 0L
              : Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
      thinkingBuffer.setLength(0);
      thinkingBytes = 0;
      return new ThinkingSnapshot(text, durationMs);
    }
  }
}
