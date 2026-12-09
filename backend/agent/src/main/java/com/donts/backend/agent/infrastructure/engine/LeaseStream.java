package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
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
import com.donts.backend.agent.infrastructure.engine.capture.CreateCaptureTool;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.DiagramRenderTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionMiddleware;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.engine.mcp.McpDiscoverToolHandler;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.observability.MeasuredAgentTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.skill.SkillToolHandler;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentEventType;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.ModelCallStartEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ThinkingBlockDeltaEvent;
import io.agentscope.core.event.ToolCallStartEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import java.util.List;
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
  /** 单次模型调用流式正文本地缓存字符上限，用于 MAX_TOKENS 截断诊断与续写判定。 */
  private static final int MAX_PARTIAL_TEXT_CHARS = 131_072;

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

  /** MCP 服务与工具发现工具（mcp_discover）。 */
  private final McpDiscoverToolHandler mcpDiscoverTool;

  /** MCP 统一调用与授权申请工具（mcp_call）。 */
  private final McpCallToolHandler mcpCallTool;

  /** 无状态文档读写与局部编辑工具（read_doc / write_doc / edit_doc）。 */
  private final DocumentAuthoringTools documentAuthoringTools;

  /** E2B 离线图表与 HTML 渲染自检工具（render_diagram）。 */
  private final DiagramRenderTool diagramRenderTool;

  /** 纯文字收集箱创建工具（create_capture）。 */
  private final CreateCaptureTool createCaptureTool;

  /** 按配置装配的精简联网工具（web_search / web_fetch）。 */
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

  /** Bypass 模式下标记可自动入队的 MCP 操作存储端口。 */
  private final ExternalActionStore externalActions;

  /** 当前会话模型是否支持视觉图像输入（透传给 render_diagram 等多模态预览工具）。 */
  private final BooleanSupplier visionSupported;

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
    Toolkit toolkit =
        unifiedToolkit(lease, control, snapshot, session, bridgedPending, bridgedUnknown);
    if (snapshot.toolNames().contains(AgentToolNames.DELEGATE_TASKS)) {
      SelectedTaskModel childModel = model.forDelegation();
      ModelExecutionOptions childOptions =
          input.policy() == null
              ? ModelExecutionOptions.defaults()
              : input.policy().initialOptions();
      BooleanSupplier delegateVision = visionSupported == null ? () -> false : visionSupported;
      toolkit.registerAgentTool(
          MeasuredAgentTools.wrap(
              delegateTasks.tool(
                  lease, snapshot, control, childModel, childOptions, delegateVision)));
    }
    ModelExecutionOptions fallbackOptions =
        input.policy() == null ? ModelExecutionOptions.defaults() : input.policy().initialOptions();
    ContextCompactionMiddleware compaction =
        new ContextCompactionMiddleware(
            model.forCompaction(),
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
          snapshot);
    }
    return HarnessFactory.agent(model, guarded, toolkit, execution, compaction, tracing, snapshot);
  }

  StreamResult runPhase(HarnessAgent harness, List<Msg> messages, RuntimeContext context) {
    RunLease lease = input.lease();
    List<Msg> nextInput;
    try {
      nextInput = fence.fenced(lease, () -> approvalResumption.input(lease, guarded, messages));
    } catch (ApprovalRequiredException stillPending) {
      return new StreamResult(
          null,
          new EngineRunResult.PausedForDecision(null, null, "等待用户确认挂起提案。"),
          false,
          false,
          null);
    }
    if (!control.keepRunning()) {
      throw new CancellationException();
    }
    AtomicReference<String> answer = new AtomicReference<>();
    StringBuilder partialText = new StringBuilder();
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
                    consume(
                        event,
                        input,
                        control,
                        stream,
                        answer,
                        partialText,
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
    return new StreamResult(
        answer.get(), partialText.toString(), stopped, external.get(), modelCalled.get(), failure);
  }

  private Toolkit unifiedToolkit(
      RunLease lease,
      RunControl control,
      CapabilitySnapshot snapshot,
      DemandSandbox session,
      AtomicReference<ToolOutcome.AwaitingDecision<?>> bridgedPending,
      AtomicReference<ToolOutcome.OutcomeUnknown<?>> bridgedUnknown) {
    BooleanSupplier active = control::keepRunning;
    Toolkit toolkit = new Toolkit();
    for (Toolkit source : collectToolSources(lease, active, snapshot, session)) {
      for (String name : source.getToolNames()) {
        toolkit.registerAgentTool(MeasuredAgentTools.wrap(source.getTool(name)));
      }
    }
    if (snapshot.toolNames().contains(AgentToolNames.LOAD_SKILL)) {
      if (agentSkills == null) {
        throw new IllegalStateException("AgentSkills unavailable for task with frozen skills");
      }
      SkillToolHandler skillTool =
          new SkillToolHandler(
              agentSkills,
              lease,
              snapshot.skills(),
              snapshot.sandboxEnabled(),
              session,
              agentBlockingScheduler);
      toolkit.registerAgentTool(MeasuredAgentTools.wrap(skillTool));
    }
    if (snapshot.toolNames().contains(UserInputTools.ASK_USER)) {
      if (userInputTools == null) {
        throw new IllegalStateException("UserInputTools unavailable");
      }
      Toolkit userInput = userInputTools.toolkit(lease);
      toolkit.registerAgentTool(
          MeasuredAgentTools.wrap(userInput.getTool(UserInputTools.ASK_USER)));
    }
    // 将统一应用层 ToolDispatcher 管理的全部工具（如 search / read_ref / memory）桥接注册到工具箱。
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

  private List<Toolkit> collectToolSources(
      RunLease lease, BooleanSupplier active, CapabilitySnapshot snapshot, DemandSandbox session) {
    List<Toolkit> sources = new java.util.ArrayList<>();
    BooleanSupplier readDocVision = visionSupported == null ? () -> false : visionSupported;
    if (documentAuthoringTools != null) {
      sources.add(
          documentAuthoringTools.toolkit(
              lease,
              active,
              snapshot.approvalMode(),
              snapshot.documentDraft(),
              session,
              readDocVision));
    }
    BooleanSupplier vision = visionSupported == null ? () -> true : visionSupported;
    if (diagramRenderTool != null && snapshot.toolNames().contains(AgentToolNames.RENDER_DIAGRAM)) {
      sources.add(diagramRenderTool.toolkit(lease, active, session, vision));
    }
    if (createCaptureTool != null && snapshot.toolNames().contains(AgentToolNames.CREATE_CAPTURE)) {
      sources.add(createCaptureTool.toolkit(lease, snapshot.approvalMode()));
    }
    if (mcpDiscoverTool != null && snapshot.toolNames().contains(AgentToolNames.MCP_DISCOVER)) {
      sources.add(mcpDiscoverTool.toolkit(lease));
    }
    if (mcpCallTool != null && snapshot.toolNames().contains(AgentToolNames.MCP_CALL)) {
      sources.add(mcpCallTool.toolkit(lease, snapshot.approvalMode(), externalActions));
    }
    if (tavilyTools != null) {
      sources.add(tavilyTools.toolkit(lease, active));
    }
    return sources;
  }

  @SuppressWarnings("unused")
  private void consume(
      AgentEvent event,
      RunInput runInput,
      RunControl control,
      StreamSink stream,
      AtomicReference<String> result,
      AtomicReference<EngineRunResult> paused,
      AtomicBoolean external,
      AtomicBoolean modelCalled) {
    consume(
        event,
        runInput,
        control,
        stream,
        result,
        new StringBuilder(),
        paused,
        external,
        modelCalled);
  }

  private void consume(
      AgentEvent event,
      RunInput runInput,
      RunControl control,
      StreamSink stream,
      AtomicReference<String> result,
      StringBuilder partialText,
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
      partialText.setLength(0);
      history.progress(lease, "model");
    } else if (event instanceof ToolCallStartEvent tool
        && TaskToolCatalog.allows(tool.getToolCallName())) {
      history.progress(lease, "preparing:" + tool.getToolCallName());
    } else if (event instanceof ThinkingBlockDeltaEvent thinking) {
      stream.thinking(thinking.getDelta());
    } else if (event instanceof TextBlockDeltaEvent text) {
      String delta = text.getDelta();
      appendPartialText(partialText, delta);
      stream.accept(delta);
    } else if (event instanceof AgentResultEvent answer) {
      Object status = answer.getResult().getMetadata().get("openai.response.status");
      if (status != null && !"completed".equals(status)) {
        throw new IllegalStateException("Provider result is not completed");
      }
      result.set(answer.getResult().getTextContent());
    } else if (event instanceof RequireExternalExecutionEvent pending) {
      approvalHandler.handleExternalExecution(pending, lease, paused, external);
    } else if (event.getType() == AgentEventType.EXCEED_MAX_ITERS
        || event.getType() == AgentEventType.ALL_TOOLS_DENIED
        || event.getType() == AgentEventType.REQUIRE_USER_CONFIRM
        || event.getType() == AgentEventType.REQUIRE_EXTERNAL_EXECUTION) {
      throw new IllegalStateException("Unsupported execution outcome");
    }
  }

  private static void appendPartialText(StringBuilder partialText, String delta) {
    if (delta == null || delta.isEmpty()) {
      return;
    }
    int remaining = MAX_PARTIAL_TEXT_CHARS - partialText.length();
    if (remaining <= 0) {
      return;
    }
    if (delta.length() <= remaining) {
      partialText.append(delta);
    } else {
      partialText.append(delta, 0, remaining);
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
