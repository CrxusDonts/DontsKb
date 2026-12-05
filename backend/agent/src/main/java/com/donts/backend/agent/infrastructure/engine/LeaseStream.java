package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine.StreamResult;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionMiddleware;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.skill.UserSkillRepository;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentEventType;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.AllToolsDeniedEvent;
import io.agentscope.core.event.ModelCallStartEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ThinkingBlockDeltaEvent;
import io.agentscope.core.event.ToolCallStartEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.util.context.Context;

/** 同一租约下的 SDK 流执行环境。桥接工具的停机信号单向写入，任一阶段观察到后立即交回调用者。 */
@Slf4j
@RequiredArgsConstructor
public class LeaseStream {
  /** 当前任务与冻结的能力。 */
  private final RunInput input;

  /** 保存增量回答及事件边界。 */
  private final StreamSink stream;

  /** 租约存活与主动取消信号。 */
  private final RunControl control;

  /** 本次租约可选的沙箱。 */
  private final DemandSandbox session;

  /** 恢复和写入当前目标版本的检查点。 */
  private final FencedAgentStateStore guarded;

  /** 个人长期记忆存储端口。 */
  private final PersonalMemoryStore personalMemory;

  /** 本人知识检索与冻结材料读取工具。 */
  private final KnowledgeTools knowledgeTools;

  /** 任务授权范围内的只读远程查询工具。 */
  private final McpTools mcpTools;

  /** 只能生成远程操作提案的工具适配。 */
  private final McpActionTools actionTools;

  /** 文档正文读取和能力查询。 */
  private final DocumentReadTools documentReads;

  /** 提供用于恢复 ASK 断点的系统校验决定。 */
  private final DocumentCandidates documentCandidates;

  /** 受控作品与源码工具。 */
  private final ArtifactTools artifactTools;

  /** 收集材料读取及新建条目提案工具。 */
  private final CaptureTools captureTools;

  /** 按配置装配的联网工具。 */
  private final TavilyTools tavilyTools;

  /** 将产品审批决议与正式回执接回框架断点。 */
  private final ApprovalResumption approvalResumption;

  /** 任务租约围栏端口。 */
  private final TaskFence fence;

  /** 任务预算查询、预留与结算端口。 */
  private final TaskBudgetStore budgets;

  /** 任务阶段进展与执行轨迹存储端口。 */
  private final ExecutionHistoryStore history;

  /** 隔离阻塞模型与工具调用的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** 显式授权任务的远端沙箱生命周期与作品交付。 */
  private final SandboxExecution sandboxExecution;

  /** 受理时显式允许的只读结果恢复工具。 */
  private final ResultReadTool resultReadTool;

  /** 标准 Agent Skills 服务。 */
  private final AgentSkills agentSkills;

  /** 向用户发起结构化确认的原生 HITL 工具。 */
  private final UserInputTools userInputTools;

  /** 统一应用层工具调度器。 */
  private final ToolDispatcher toolDispatcher;

  /** 应用层 ToolHandler 到 AgentScope ToolBase 的桥接器。 */
  private final AgentScopeToolBridge toolBridge;

  /** 按父运行权限与预算装配原生子 Agent。 */
  private final DelegateTasksTool delegateTasks;

  /** 审批及外部执行事件处理器。 */
  private final AgentApprovalEventHandler approvalHandler;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  /** 桥接工具在并行工作线程中产生的首个待决策操作。 */
  private final AtomicReference<ToolOutcome.AwaitingDecision<?>> bridgedPending =
      new AtomicReference<>();

  /** 桥接工具在并行工作线程中产生的首个结果未知操作。 */
  private final AtomicReference<ToolOutcome.OutcomeUnknown<?>> bridgedUnknown =
      new AtomicReference<>();

  HarnessAgent harness(SelectedTaskModel model) {
    RunLease lease = input.lease();
    CapabilitySnapshot snapshot = input.capabilities();
    Set<String> dispatchedNames =
        toolDispatcher == null ? Set.of() : toolDispatcher.registeredNames();
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            input.policy(),
            snapshot,
            control::keepRunning,
            agentBlockingScheduler,
            personalMemory,
            dispatchedNames,
            toolDispatcher == null ? null : toolDispatcher.loopGuard());
    if (session != null) {
      execution.onSkillAccessed(session::notifySkillAccessed);
    }
    List<AgentSkillRepository> skillRepositories = skillRepositories(lease, snapshot, session);
    Toolkit toolkit =
        unifiedToolkit(lease, control, snapshot, session, bridgedPending, bridgedUnknown);
    if (snapshot.toolNames().contains(AgentToolNames.DELEGATE_TASKS)) {
      boolean childReader =
          resultReadTool != null && snapshot.toolNames().contains(ResultReadTool.NAME);
      SelectedTaskModel childModel = model.forDelegation(childReader);
      ModelExecutionOptions childOptions =
          input.policy() == null
              ? ModelExecutionOptions.defaults()
              : input.policy().initialOptions();
      toolkit.registerAgentTool(
          delegateTasks.tool(lease, snapshot, control, childModel, childOptions));
    }
    ModelExecutionOptions fallbackOptions =
        input.policy() == null ? ModelExecutionOptions.defaults() : input.policy().initialOptions();
    ContextCompactionMiddleware compaction =
        new ContextCompactionMiddleware(
            model.forCompaction(),
            model.projection(),
            model.isReaderAuthorized(),
            history,
            lease,
            () -> model.resolveWindowSpec(fallbackOptions),
            control::keepRunning,
            agentBlockingScheduler,
            tracer);
    LangfuseAgentMiddleware tracing = tracer == null ? null : tracer.middleware("DontsKb");
    model.enableOverflowRecovery();
    if (session != null) {
      return sandboxExecution.harness(
          model,
          guarded,
          toolkit,
          execution,
          compaction,
          tracing,
          lease,
          session,
          control::keepRunning,
          snapshot,
          skillRepositories);
    }
    return HarnessFactory.agent(
        model, guarded, toolkit, execution, compaction, tracing, skillRepositories, snapshot);
  }

  StreamResult runPhase(
      HarnessAgent harness,
      List<Msg> messages,
      RuntimeContext context,
      TruncationRecovery recovery) {
    RunLease lease = input.lease();
    List<Msg> nextInput;
    try {
      Map<String, String> systemDecisions = documentCandidates.systemDecisions(lease);
      nextInput =
          fence.fenced(
              lease, () -> approvalResumption.input(lease, guarded, messages, systemDecisions));
    } catch (ApprovalRequiredException stillPending) {
      return new StreamResult(
          null,
          new EngineRunResult.PausedForDecision(null, null, "等待用户确认挂起提案。"),
          false,
          false,
          null);
    }
    context.put(TrustedAskResumption.class, TrustedAskResumption.from(nextInput));
    if (!control.keepRunning()) {
      throw new CancellationException();
    }
    AtomicReference<String> answer = new AtomicReference<>();
    AtomicReference<EngineRunResult> stoppedSignal = new AtomicReference<>();
    AtomicBoolean external = new AtomicBoolean();
    AtomicBoolean modelCalled = new AtomicBoolean();
    AtomicBoolean cancelledBySignal = new AtomicBoolean();
    Mono<Void> cancelSignal =
        control.cancelSignal().doOnSuccess(ignored -> cancelledBySignal.set(true));
    Consumer<Throwable> droppedErrorHandler =
        dropped -> {
          if (dropped instanceof CancellationException) {
            log.debug("Agent stream cancelled and dropped signal: taskId={}", lease.taskId());
          } else {
            log.warn(
                "Agent stream dropped error after termination: taskId={}, cause={}",
                lease.taskId(),
                dropped == null ? "unknown" : dropped.getClass().getSimpleName());
          }
        };
    RuntimeException failure = null;
    try {
      io.opentelemetry.context.Context currentOtel = io.opentelemetry.context.Context.current();
      Flux<AgentEvent> eventStream =
          harness
              .streamEvents(nextInput, context)
              .subscribeOn(agentBlockingScheduler)
              .publishOn(agentBlockingScheduler, 1)
              .takeUntilOther(cancelSignal)
              .doOnNext(
                  event -> {
                    if (session != null) {
                      session.throwIfFailed();
                    }
                    recovery.observe(event);
                    consume(
                        event,
                        input,
                        control,
                        stream,
                        answer,
                        stoppedSignal,
                        external,
                        modelCalled);
                  })
              .contextWrite(Context.of("reactor.onErrorDropped.local", droppedErrorHandler));
      if (tracer != null && tracer.isEnabled()) {
        eventStream = tracer.withOtelContext(eventStream, currentOtel);
      }
      eventStream.blockLast(budgets.remaining(lease).phaseDeadline());
    } catch (RuntimeException error) {
      if (cancelledBySignal.get() || !control.keepRunning()) {
        throw error;
      }
      failure = error;
    }
    if (cancelledBySignal.get() || !control.keepRunning()) {
      throw new CancellationException();
    }
    EngineRunResult stopped =
        stoppedForToolOutcome(stoppedSignal.get(), bridgedPending.get(), bridgedUnknown.get());
    return new StreamResult(answer.get(), stopped, external.get(), modelCalled.get(), failure);
  }

  private List<AgentSkillRepository> skillRepositories(
      RunLease lease, CapabilitySnapshot snapshot, DemandSandbox session) {
    if (snapshot.skills().isEmpty()) {
      return List.of();
    }
    if (agentSkills == null) {
      throw new IllegalStateException("AgentSkills unavailable for task with frozen skills");
    }
    Consumer<String> onSkillAccessed = session == null ? null : session::notifySkillAccessed;
    return List.of(
        new UserSkillRepository(
            agentSkills,
            lease.ownerId(),
            snapshot.skills(),
            snapshot.sandboxEnabled(),
            onSkillAccessed));
  }

  private Toolkit unifiedToolkit(
      RunLease lease,
      RunControl control,
      CapabilitySnapshot snapshot,
      DemandSandbox session,
      AtomicReference<ToolOutcome.AwaitingDecision<?>> bridgedPending,
      AtomicReference<ToolOutcome.OutcomeUnknown<?>> bridgedUnknown) {
    BooleanSupplier active = control::keepRunning;
    Toolkit toolkit = knowledgeTools.toolkit(lease);
    Toolkit artifacts =
        session == null
            ? artifactTools.toolkit(lease, active, snapshot.artifactKinds())
            : artifactTools.toolkit(lease, active, snapshot.artifactKinds(), session);
    List<Toolkit> sources =
        List.of(
            documentReads.toolkit(lease, active),
            artifacts,
            captureTools.toolkit(lease),
            mcpTools.toolkit(lease),
            actionTools.toolkit(lease),
            tavilyTools.toolkit(lease, active));
    for (Toolkit source : sources) {
      for (String name : source.getToolNames()) {
        toolkit.registerAgentTool(source.getTool(name));
      }
    }
    if (snapshot.toolNames().contains(UserInputTools.ASK_USER)) {
      if (userInputTools == null) {
        throw new IllegalStateException("UserInputTools unavailable");
      }
      Toolkit userInput = userInputTools.toolkit(lease);
      toolkit.registerAgentTool(userInput.getTool(UserInputTools.ASK_USER));
    }
    if (snapshot.toolNames().contains(ResultReadTool.NAME)) {
      if (resultReadTool == null) {
        throw new IllegalStateException("Result reader unavailable");
      }
      Toolkit reader = resultReadTool.toolkit(lease);
      toolkit.registerAgentTool(reader.getTool(ResultReadTool.NAME));
    }
    // 将统一应用层 ToolDispatcher 管理的全部工具（如 open_reference）桥接注册到工具箱。
    if (toolBridge != null) {
      toolBridge.attach(toolkit, lease, snapshot, control, session, bridgedPending, bridgedUnknown);
    }
    for (String name : Set.copyOf(toolkit.getToolNames())) {
      if (!snapshot.toolNames().contains(name)) {
        toolkit.removeTool(name);
      }
    }
    return toolkit;
  }

  private void consume(
      AgentEvent event,
      RunInput runInput,
      RunControl control,
      StreamSink stream,
      AtomicReference<String> result,
      AtomicReference<EngineRunResult> paused,
      AtomicBoolean external,
      AtomicBoolean modelCalled) {
    RunLease lease = runInput.lease();
    // 1. 非增量控制事件前先刷新流式输出边界，保证事件时序严格有序。
    if (!(event instanceof TextBlockDeltaEvent) && !(event instanceof ThinkingBlockDeltaEvent)) {
      stream.boundary();
    }
    if (event instanceof ModelCallStartEvent) {
      modelCalled.set(true);
      history.progress(lease, "model");
    } else if (event instanceof ToolCallStartEvent tool
        && TaskToolCatalog.allows(tool.getToolCallName())) {
      history.progress(lease, "preparing:" + tool.getToolCallName());
    } else if (event instanceof ThinkingBlockDeltaEvent thinking) {
      stream.thinking(thinking.getDelta());
    } else if (event instanceof TextBlockDeltaEvent text) {
      stream.accept(text.getDelta());
    } else if (event instanceof AgentResultEvent answer) {
      Object status = answer.getResult().getMetadata().get("openai.response.status");
      if (status != null && !"completed".equals(status)) {
        throw new IllegalStateException("Provider result is not completed");
      }
      result.set(answer.getResult().getTextContent());
    } else if (event instanceof RequireUserConfirmEvent pending) {
      approvalHandler.prepareApproval(pending, runInput, control, paused, external);
    } else if (event instanceof RequireExternalExecutionEvent pending) {
      approvalHandler.handleExternalExecution(pending, lease, paused, external);
    } else if (event instanceof AllToolsDeniedEvent denied
        && approvalHandler.trustedValidationDenial(lease, denied)) {
      // 可信系统校验拒绝的诊断已写回框架；允许原生循环继续修正，不能当作用户批准。
    } else if (event.getType() == AgentEventType.EXCEED_MAX_ITERS
        || event.getType() == AgentEventType.ALL_TOOLS_DENIED
        || event.getType() == AgentEventType.REQUIRE_USER_CONFIRM
        || event.getType() == AgentEventType.REQUIRE_EXTERNAL_EXECUTION) {
      throw new IllegalStateException("Unsupported execution outcome");
    }
  }

  private static EngineRunResult stoppedForToolOutcome(
      EngineRunResult paused,
      ToolOutcome.AwaitingDecision<?> pending,
      ToolOutcome.OutcomeUnknown<?> unknown) {
    if (unknown != null) {
      return new EngineRunResult.OutcomeUnknown(
          null, unknown.operationId(), unknown.targetRef(), unknown.diagnostic());
    }
    if (pending != null) {
      return new EngineRunResult.PausedForDecision(
          pending.proposalId(), pending.proposalKind(), pending.summary());
    }
    return paused;
  }
}
