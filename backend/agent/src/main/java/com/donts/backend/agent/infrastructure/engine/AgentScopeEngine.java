package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.content.DocumentCandidates;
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
import com.donts.backend.agent.infrastructure.engine.TruncationRecovery.RecoveryPlan;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.Toolkit;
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
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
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

  /** 只读结果请求投影。 */
  private final ToolResultProjection resultProjection;

  /** 受理时显式允许的只读结果恢复工具。 */
  private final ResultReadTool resultReadTool;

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

  /** Bypass 模式下自动应用文档提案的可选服务。 */
  private final ObjectProvider<ApprovalService> approvalService;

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
    try (DemandSandbox session = sandboxExecution.demand(lease, snapshot)) {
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
    CapabilitySnapshot snapshot = runInput.capabilities();
    SelectedTaskModel selected =
        new SelectedTaskModel(
            Objects.requireNonNull(modelSelections),
            modelFactory,
            lease,
            resultProjection,
            snapshot.toolNames().contains(ResultReadTool.NAME));
    selected.setModelGate(modelGate);
    selected.setTracer(tracer);
    selected.setKeepRunning(control::keepRunning);

    List<Msg> messages = initialInput(runInput, session);
    FencedAgentStateStore guarded = executionState(lease, session);
    TruncationRecovery recovery =
        new TruncationRecovery(
            budgets, modelSelections, fence, guarded, runInput, messages.getLast());
    LeaseStream execution =
        new LeaseStream(
            runInput,
            stream,
            control,
            session,
            guarded,
            personalMemory,
            knowledgeTools,
            mcpTools,
            actionTools,
            documentReads,
            documentCandidates,
            artifactTools,
            captureTools,
            tavilyTools,
            approvalResumption,
            fence,
            budgets,
            history,
            agentBlockingScheduler,
            sandboxExecution,
            resultReadTool,
            agentSkills,
            userInputTools,
            toolDispatcher,
            toolBridge,
            delegateTasks,
            approvalHandler(),
            tracer);
    SettlementFeedback.Signal feedback = new SettlementFeedback.Signal();
    RuntimeContext context =
        RuntimeContext.builder().userId(lease.ownerId()).sessionId(lease.runId()).build();
    context.put(SettlementFeedback.Signal.class, feedback);
    context.put(FrozenPreferenceScope.class, FrozenPreferenceScope.from(runInput.history()));
    if (session != null) {
      SandboxContext sandboxContext = SandboxContext.builder().externalSandbox(session).build();
      context.put(SandboxContext.class, sandboxContext);
    }

    try (HarnessAgent harness = execution.harness(selected)) {
      int externalPhases = 0;
      boolean deliveryRetried = false;
      while (true) {
        ExecutionMessages.Pending candidateTrace = new ExecutionMessages.Pending();
        context.put(ExecutionMessages.Pending.class, candidateTrace);
        StreamResult phase = execution.runPhase(harness, messages, context, recovery);
        if (phase.failure() != null) {
          IncompleteModelOutputException incomplete =
              IncompleteModelOutputException.findIn(phase.failure());
          EngineRunResult stopped =
              stoppedAfterFailure(incomplete != null, deliveryCheck, phase.stopped());
          if (stopped != null) {
            return stopped;
          }
          RecoveryPlan plan = recovery.replan(incomplete, phase.external());
          if (plan == null) {
            throw phase.failure();
          }
          recovery.disable();
          stream.boundary();
          recovery.closePartialAnswer(streams);
          Toolkit toolkit = harness.getToolkit();
          Set<String> readOnlyTools =
              toolkit.getToolNames().stream()
                  .filter(name -> toolkit.getTool(name).isReadOnly())
                  .collect(Collectors.toUnmodifiableSet());
          selected.recoverNextRequest(plan.tools(), plan.instruction(), readOnlyTools);
          messages = List.of();
          log.info(
              "Agent 输出截断后重新规划：taskId={}, runId={}, mode={}",
              lease.taskId(),
              lease.runId(),
              plan.tools() != null ? plan.tools().mode() : "checkpoint_replan");
          continue;
        }

        // 结果未知或需用户决策时，即使同一流还报告了可自动处理的外部请求，也必须先停下。
        if (phase.stopped() != null) {
          return phase.stopped();
        }
        externalPhases = advanceExternalPhases(externalPhases, phase);
        if (phase.external()) {
          continue;
        }

        DeliveryProgress progress =
            phase.answer() != null && deliveryCheck != null
                ? deliveryCheck.apply(phase.answer())
                : null;
        candidateTrace.settle(
            phase.answer() != null && (progress == null || !progress.discardCandidate()));
        if (progress != null) {
          if (progress.discardCandidate()) {
            stream.boundary();
            streams.discardAnswer(lease);
          }
          EngineRunResult committed = stoppedForDeliveryOutcome(progress);
          if (committed != null) {
            return committed;
          }
          if (progress.verdict() == DeliveryVerdict.NEEDS_WORK && !deliveryRetried) {
            deliveryRetried = true;
            externalPhases = 0;
            recovery.disable();
            if (!progress.discardCandidate()) {
              streams.retryAnswer(lease);
            }
            feedback.request(progress.retryInstruction());
            messages = List.of();
            continue;
          }
        }
        return new EngineRunResult.Completed(phase.answer(), List.of());
      }
    }
  }

  private AgentApprovalEventHandler approvalHandler() {
    return new AgentApprovalEventHandler(
        documentCandidates,
        actionTools,
        captureTools,
        toolDispatcher,
        userInputTools,
        approvalService,
        externalActions);
  }

  private ArrayList<Msg> initialInput(RunInput runInput, DemandSandbox session) {
    return new AgentInitialInputAssembler(
            agentStateStore, outputInputs, documentCandidates, materialStore)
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
   * @param stopped 已观察到的产品挂起或未知结果
   * @param external 本阶段有可由权威回执接续的工具调用
   * @param modelCalled 本阶段是否发起过模型调用，用于跨轮重置连续外部调用上限
   * @param failure SDK 订阅异常，正常结束时为空
   */
  record StreamResult(
      String answer,
      EngineRunResult stopped,
      boolean external,
      boolean modelCalled,
      RuntimeException failure) {}
}
