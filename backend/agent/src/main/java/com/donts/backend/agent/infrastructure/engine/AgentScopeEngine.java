package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CreateCaptureTool;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.DiagramRenderTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.engine.mcp.McpDiscoverToolHandler;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.sandbox.SandboxContext;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CancellationException;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import reactor.core.Disposable;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 精简后的 AgentScope 执行引擎适配器；仅聚焦 Harness 装配、事件流与 ASK 暂停循环、
 * ToolDispatcher 桥接与阶段性交付核验回调，彻底剥离旧版 CandidateSettlement 收口耦合。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentScopeEngine implements AgentEngine {
  /** 用户主动确认的个人记忆存储，每次模型请求实时读取。 */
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

  /** 框架状态的持久化存储，执行时另加租约隔离。 */
  private final AgentStateStore agentStateStore;

  /** 任务租约围栏端口。 */
  private final TaskFence fence;

  /** 任务预算查询、预留与结算端口。 */
  private final TaskBudgetStore budgets;

  /** 任务流式增量与重试重置端口。 */
  private final TaskStreamStore streams;

  /** 任务阶段进展与执行轨迹存储端口。 */
  private final ExecutionHistoryStore history;

  /** 任务冻结材料清单读取端口。 */
  private final TaskMaterialStore materialStore;

  /** 隔离阻塞模型与工具调用的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** 通过官方公开 Builder 装配模型。 */
  private final AgentModelFactory modelFactory;

  /** 显式授权任务的远端沙箱生命周期与作品交付。 */
  private final SandboxExecution sandboxExecution;

  /** 按请求提交会话模型选择与预算事务。 */
  private final TaskModelSelections modelSelections;

  /** 同进程全部模型请求共享的有界准入。 */
  private final AgentModelGate modelGate;

  /** 标准 Agent Skills 服务（普通与沙箱任务共享）。 */
  private final AgentSkills agentSkills;

  /** 向用户发起结构化确认的原生 HITL 工具。 */
  private final UserInputTools userInputTools;

  /** 统一应用层工具调度器（提供已接管工具名集合）。 */
  private final ToolDispatcher toolDispatcher;

  /** 应用层 ToolHandler 到 AgentScope ToolBase 的桥接器。 */
  private final AgentScopeToolBridge toolBridge;

  /** 首轮由用户明确选定的产物资料。 */
  private final OutputInputMessages outputInputs;

  /** 按父运行权限与预算装配原生子 Agent。 */
  private final DelegateTasksTool delegateTasks;

  /** 提案持久化查询端口（用于判定挂起工具调用是否等待用户确认）。 */
  private final ObjectProvider<ApprovalStore> approvalStore;

  /** Bypass 模式下标记可自动入队的 MCP 操作的可选存储端口。 */
  private final ObjectProvider<ExternalActionStore> externalActions;

  /** Langfuse OpenTelemetry 追踪门面。 */
  private final AgentTracer tracer;

  @Override
  public EngineRunResult execute(
      RunInput input,
      StreamSink stream,
      RunControl control,
      Function<String, DeliveryProgress> deliveryCheck) {
    RunLease lease = input.lease();
    CapabilitySnapshot snapshot = input.capabilities();
    // 1. 核对不可变运行输入与冻结能力快照，确保无历史缺口或越权配置。
    if (snapshot == null
        || !snapshot.taskId().equals(lease.taskId())
        || snapshot.admissionGoalRevision() > lease.goalRevision()
        || input.policy() == null) {
      throw new IllegalStateException("Invalid task execution snapshot");
    }
    TaskToolCatalog.expected(snapshot);
    if (!snapshot.sandboxEnabled()) {
      return executeLease(input, stream, control, deliveryCheck, null);
    }
    // 2. 启用沙箱时挂载按需沙箱与响应取消订阅；正常结束、等待决策或模型超时且沙箱健康时尝试热保持。
    if (!control.keepRunning()) {
      throw new CancellationException();
    }
    try (DemandSandbox session =
        sandboxExecution.demand(lease, snapshot, input.activatedSkills())) {
      Disposable cancelSub =
          control.cancelSignal().subscribe(ignored -> {}, error -> session.close(), session::close);
      boolean cleanEnd = false;
      boolean modelTimeout = false;
      try {
        RunControl sandboxControl =
            new RunControl() {
              @Override
              public boolean keepRunning() {
                if (!control.keepRunning()) {
                  return false;
                }
                sandboxExecution.authorize(lease, session);
                return true;
              }

              @Override
              public Instant deadline() {
                return control.deadline();
              }

              @Override
              public Mono<Void> cancelSignal() {
                return control.cancelSignal();
              }
            };
        EngineRunResult result =
            executeLease(input, stream, sandboxControl, deliveryCheck, session);
        cleanEnd =
            result instanceof EngineRunResult.Completed
                || result instanceof EngineRunResult.PausedForDecision;
        modelTimeout =
            result instanceof EngineRunResult.Failed failed
                && TaskBlockerCode.MODEL_REQUEST_TIMEOUT.getCode().equals(failed.blockerCode());
        return result;
      } catch (RuntimeException error) {
        modelTimeout = isModelTimeout(error);
        throw error;
      } finally {
        cancelSub.dispose();
        boolean finishOk = true;
        try {
          sandboxExecution.finish(lease, session);
        } catch (Exception stopped) {
          finishOk = false;
          /* 失租、撤销或停止时不提交新检查点，远端仍由外层强制关闭。 */
        }
        if (finishOk && !session.hasFatalFailure() && control.keepRunning()) {
          if (cleanEnd) {
            tryParkIdle(session, lease, Duration.ofMinutes(5));
          } else if (modelTimeout) {
            tryParkIdle(session, lease, Duration.ofMinutes(3));
          }
        }
      }
    }
  }

  private static boolean isModelTimeout(Throwable error) {
    IncompleteModelOutputException incomplete = IncompleteModelOutputException.findIn(error);
    return incomplete != null
        && incomplete.getReason() == IncompleteModelOutputException.Reason.REQUEST_TIMEOUT;
  }

  private static void tryParkIdle(DemandSandbox session, RunLease lease, Duration idleTtl) {
    try {
      session.parkIdle(lease, idleTtl);
    } catch (RuntimeException ignored) {
      /* 热保持失败时由 try-with-resources 正常关闭远端实例。 */
    }
  }

  private EngineRunResult executeLease(
      RunInput runInput,
      StreamSink stream,
      RunControl control,
      Function<String, DeliveryProgress> deliveryCheck,
      DemandSandbox session) {
    RunLease lease = runInput.lease();
    CapabilitySnapshot snapshot = runInput.capabilities();
    Span rootSpan = startRunSpan(runInput, lease, snapshot);
    try (Scope ignored = rootSpan.makeCurrent()) {
      EngineRunResult result =
          executeTracedLease(runInput, stream, control, deliveryCheck, session);
      finishRunSpan(rootSpan, result);
      return result;
    } catch (RuntimeException | Error failure) {
      tracer.failSpan(rootSpan, failure);
      throw failure;
    } finally {
      rootSpan.end();
    }
  }

  private Span startRunSpan(RunInput runInput, RunLease lease, CapabilitySnapshot snapshot) {
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("task_id", lease.taskId());
    metadata.put("run_id", lease.runId());
    metadata.put("goal_revision", lease.goalRevision());
    metadata.put("sandbox_enabled", snapshot.sandboxEnabled());
    if (snapshot.approvalMode() != null) {
      metadata.put("approval_mode", snapshot.approvalMode().getCode());
    }
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.agent.run")
            .traceName("agent.task")
            .observationType("agent")
            .sessionId(lease.conversationId())
            .userId(lease.ownerId())
            .input(runInput.goal())
            .metadata(metadata)
            .build();
    return tracer.startSpan(traceRequest);
  }

  private void finishRunSpan(Span rootSpan, EngineRunResult result) {
    if (result instanceof EngineRunResult.Completed completed) {
      tracer.finishSpan(
          rootSpan, completed.candidateAnswer(), AgentTracer.LEVEL_DEFAULT, "completed");
    } else if (result instanceof EngineRunResult.PausedForDecision paused) {
      tracer.finishSpan(
          rootSpan, paused.summary(), AgentTracer.LEVEL_DEFAULT, "paused_for_decision");
    } else if (result instanceof EngineRunResult.OutcomeUnknown unknown) {
      tracer.finishSpan(
          rootSpan, unknown.diagnostic(), AgentTracer.LEVEL_WARNING, "outcome_unknown");
    } else if (result instanceof EngineRunResult.Failed failed) {
      tracer.finishSpan(
          rootSpan, failed.diagnostic(), AgentTracer.LEVEL_ERROR, failed.blockerCode());
    }
  }

  private EngineRunResult executeTracedLease(
      RunInput runInput,
      StreamSink stream,
      RunControl control,
      Function<String, DeliveryProgress> deliveryCheck,
      DemandSandbox session) {
    RunLease lease = runInput.lease();
    SelectedTaskModel selected =
        new SelectedTaskModel(Objects.requireNonNull(modelSelections), modelFactory, lease);
    selected.setModelGate(modelGate);
    selected.setTracer(tracer);
    selected.setKeepRunning(control::keepRunning);

    List<Msg> messages = initialInput(runInput, session);
    FencedAgentStateStore guarded = executionState(lease, session);
    ExternalActionStore externalActionStore =
        externalActions == null ? null : externalActions.getIfAvailable();
    LeaseStream execution =
        new LeaseStream(
            runInput,
            stream,
            control,
            session,
            guarded,
            personalMemory,
            mcpDiscoverTool,
            mcpCallTool,
            documentAuthoringTools,
            diagramRenderTool,
            createCaptureTool,
            tavilyTools,
            approvalResumption,
            fence,
            budgets,
            history,
            agentBlockingScheduler,
            sandboxExecution,
            agentSkills,
            userInputTools,
            toolDispatcher,
            toolBridge,
            delegateTasks,
            approvalHandler(),
            externalActionStore,
            () -> supportsVision(lease),
            tracer);
    RuntimeContext context =
        RuntimeContext.builder().userId(lease.ownerId()).sessionId(lease.runId()).build();
    if (session != null) {
      SandboxContext sandboxContext = SandboxContext.builder().externalSandbox(session).build();
      context.put(SandboxContext.class, sandboxContext);
    }

    try (HarnessAgent harness = execution.harness(selected)) {
      int externalPhases = 0;
      boolean deliveryRetried = false;
      boolean maxTokensRetried = false;
      String preservedPrefix = "";
      while (true) {
        ExecutionMessages.Pending candidateTrace = new ExecutionMessages.Pending();
        context.put(ExecutionMessages.Pending.class, candidateTrace);
        StreamResult phase = execution.runPhase(harness, messages, context);
        if (phase.failure() != null) {
          IncompleteModelOutputException incomplete =
              IncompleteModelOutputException.findIn(phase.failure());
          EngineRunResult stopped =
              stoppedAfterFailure(incomplete != null, deliveryCheck, phase.stopped());
          if (stopped != null) {
            return stopped;
          }
          MaxTokensRecovery.RecoveryPlan recovery =
              MaxTokensRecovery.recoverOrRecord(
                  incomplete,
                  runInput,
                  phase.partialText(),
                  maxTokensRetried,
                  stream,
                  streams,
                  budgets,
                  history,
                  control);
          if (recovery != null) {
            maxTokensRetried = true;
            externalPhases = 0;
            preservedPrefix =
                recovery.discardPartial()
                    ? ""
                    : MaxTokensRecovery.joinContinuation(preservedPrefix, phase.partialText());
            messages = buildReminderMessages(recovery.recoveryInstruction());
            continue;
          }
          throw phase.failure();
        }

        // 结果未知或需用户决策时，即使同一流还报告了可自动处理的外部请求，也必须先停下。
        if (phase.stopped() != null) {
          return phase.stopped();
        }
        externalPhases = advanceExternalPhases(externalPhases, phase);
        if (phase.external()) {
          continue;
        }

        String fullAnswer = MaxTokensRecovery.joinContinuation(preservedPrefix, phase.answer());
        DeliveryProgress progress = assessDelivery(deliveryCheck, fullAnswer);
        candidateTrace.settle(shouldSettleCandidate(phase.answer(), progress));
        if (progress != null) {
          if (progress.discardCandidate()) {
            stream.boundary();
            streams.discardAnswer(lease);
            preservedPrefix = "";
          }
          EngineRunResult committed = stoppedForDeliveryOutcome(progress);
          if (committed != null) {
            return committed;
          }
          if (progress.verdict() == DeliveryVerdict.NEEDS_WORK && !deliveryRetried) {
            deliveryRetried = true;
            externalPhases = 0;
            if (!progress.discardCandidate()) {
              streams.retryAnswer(lease);
            }
            messages = buildReminderMessages(progress.retryInstruction());
            continue;
          }
        }
        return new EngineRunResult.Completed(fullAnswer, List.of());
      }
    }
  }

  private static DeliveryProgress assessDelivery(
      Function<String, DeliveryProgress> deliveryCheck, String answer) {
    return answer != null && deliveryCheck != null ? deliveryCheck.apply(answer) : null;
  }

  private static boolean shouldSettleCandidate(String answer, DeliveryProgress progress) {
    return answer != null && (progress == null || !progress.discardCandidate());
  }

  private static List<Msg> buildReminderMessages(String instruction) {
    if (StringUtils.isBlank(instruction)) {
      return List.of();
    }
    Msg reminder = Msg.builder().role(MsgRole.USER).textContent(instruction.strip()).build();
    return List.of(reminder);
  }

  private AgentApprovalEventHandler approvalHandler() {
    ApprovalStore store = approvalStore == null ? null : approvalStore.getIfAvailable();
    return new AgentApprovalEventHandler(store);
  }

  private ArrayList<Msg> initialInput(RunInput runInput, DemandSandbox session) {
    return new AgentInitialInputAssembler(agentStateStore, outputInputs, materialStore, history)
        .assemble(runInput, session);
  }

  private FencedAgentStateStore executionState(RunLease lease, DemandSandbox session) {
    Runnable executionGuard =
        session == null ? () -> {} : () -> sandboxExecution.authorize(lease, session);
    return new FencedAgentStateStore(agentStateStore, fence, lease, executionGuard);
  }

  private static int advanceExternalPhases(int current, StreamResult phase) {
    int baseline = phase.modelCalled() ? 0 : current;
    if (!phase.external()) {
      return baseline;
    }
    int next = baseline + 1;
    if (next >= 3) {
      throw new IllegalStateException("Native external resolution did not settle");
    }
    return next;
  }

  private static EngineRunResult stoppedAfterFailure(
      boolean modelInterrupted,
      Function<String, DeliveryProgress> deliveryCheck,
      EngineRunResult toolOutcome) {
    if (toolOutcome instanceof EngineRunResult.OutcomeUnknown
        || !modelInterrupted
        || deliveryCheck == null) {
      return toolOutcome;
    }
    EngineRunResult committed = stoppedForDeliveryOutcome(deliveryCheck.apply(null));
    return toolOutcome != null && !(committed instanceof EngineRunResult.Failed)
        ? toolOutcome
        : committed;
  }

  private boolean supportsVision(RunLease lease) {
    return modelSelections == null || modelSelections.supportsVision(lease);
  }

  private static EngineRunResult stoppedForDeliveryOutcome(DeliveryProgress assessment) {
    if (assessment == null) {
      return null;
    }
    String unknown = TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode();
    if (unknown.equals(assessment.blockerCode())) {
      return new EngineRunResult.Failed(unknown, null, null);
    }
    if (assessment.verdict() == DeliveryVerdict.AWAITING_DECISION) {
      return new EngineRunResult.PausedForDecision(null, null, "存在待用户确认的正式提案。");
    }
    return null;
  }

  /**
   * 一次 SDK 订阅结束时的快照。异常流也可能已写入产品提案或记录外部操作结果未知。
   *
   * @param answer 本阶段完整候选答复
   * @param partialText 本阶段最近一次模型调用已流式输出的助手正文片段，用于 MAX_TOKENS 恢复分析
   * @param stopped 已观察到的产品挂起或未知结果
   * @param external 本阶段有可由权威回执接续的工具调用
   * @param modelCalled 本阶段是否发起过模型调用，用于跨轮重置连续外部调用上限
   * @param failure SDK 订阅异常，正常结束时为空
   */
  record StreamResult(
      String answer,
      String partialText,
      EngineRunResult stopped,
      boolean external,
      boolean modelCalled,
      RuntimeException failure) {
    StreamResult(
        String answer,
        EngineRunResult stopped,
        boolean external,
        boolean modelCalled,
        RuntimeException failure) {
      this(answer, "", stopped, external, modelCalled, failure);
    }
  }
}
