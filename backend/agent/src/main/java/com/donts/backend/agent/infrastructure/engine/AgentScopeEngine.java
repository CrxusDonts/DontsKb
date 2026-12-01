package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.ModelRequestObservation;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.prompt.PromptContextData;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxLeaseWatch;
import com.donts.backend.agent.infrastructure.engine.skill.UserSkillRepository;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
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
import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.core.util.MessageUtils;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.sandbox.SandboxContext;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.util.context.Context;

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

  @Override
  public EngineRunResult execute(
      RunInput input,
      StreamSink stream,
      RunControl control,
      Supplier<DeliveryAssessment> deliveryCheck) {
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
    // 2. 启用沙箱时挂载按需沙箱与看门狗，并在正常完成或等待决策时尝试热保持。
    try (SandboxLeaseWatch watch = new SandboxLeaseWatch(control::keepRunning);
        DemandSandbox session = sandboxExecution.demand(lease, snapshot)) {
      boolean cleanEnd = false;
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
              public java.time.Instant deadline() {
                return control.deadline();
              }
            };
        EngineRunResult result =
            executeLease(input, stream, sandboxControl, deliveryCheck, session);
        cleanEnd =
            result instanceof EngineRunResult.Completed
                || result instanceof EngineRunResult.PausedForDecision;
        return result;
      } finally {
        try {
          sandboxExecution.finish(lease, session);
        } catch (Exception stopped) {
          cleanEnd = false;
          /* 失租、撤销或停止时不提交新检查点，远端仍由外层强制关闭。 */
        }
        if (cleanEnd && control.keepRunning()) {
          try {
            session.parkIdle(lease, Duration.ofMinutes(5));
          } catch (RuntimeException ignored) {
            /* 热保持失败时由 try-with-resources 正常关闭远端实例。 */
          }
        }
      }
    }
  }

  private EngineRunResult executeLease(
      RunInput runInput,
      StreamSink stream,
      RunControl control,
      Supplier<DeliveryAssessment> deliveryCheck,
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

    // 1. 构造首次输入消息与租约隔离状态存储；断点恢复时跳过历史注入避免重复。
    ArrayList<Msg> messages = initialInput(runInput, session);
    AtomicReference<String> answerRef = new AtomicReference<>();
    AtomicReference<EngineRunResult.PausedForDecision> pausedRef = new AtomicReference<>();
    AtomicReference<ToolOutcome.AwaitingDecision<?>> bridgedPending = new AtomicReference<>();
    AtomicReference<ToolOutcome.OutcomeUnknown<?>> bridgedUnknown = new AtomicReference<>();
    AtomicBoolean external = new AtomicBoolean();
    FencedAgentStateStore guarded = executionState(lease, session);
    TruncationRecovery recovery = new TruncationRecovery(guarded, runInput, messages.getLast());

    // 2. 仅装配能力快照授权的工具与权限，并把应用层 ToolDispatcher 通过桥接器注册进 Toolkit。
    try (HarnessAgent harness =
        harness(selected, runInput, control, guarded, session, bridgedPending, bridgedUnknown)) {
      RuntimeContext ctx =
          RuntimeContext.builder().userId(lease.ownerId()).sessionId(lease.runId()).build();
      SettlementFeedback.Signal settlementFeedback = new SettlementFeedback.Signal();
      ctx.put(SettlementFeedback.Signal.class, settlementFeedback);
      ctx.put(FrozenPreferenceScope.class, FrozenPreferenceScope.from(runInput.history()));
      if (session != null) {
        SandboxContext sandboxContext = SandboxContext.builder().externalSandbox(session).build();
        ctx.put(SandboxContext.class, sandboxContext);
      }
      Mono<Object> cancellation =
          Flux.interval(Duration.ofSeconds(1))
              .publishOn(agentBlockingScheduler, 1)
              .filter(ignored -> !control.keepRunning())
              .next()
              .flatMap(ignored -> Mono.error(new CancellationException()));

      // 3. 推进执行与断点恢复循环；如应用层交付检查返回 NEEDS_WORK 则回注精准缺口指令补做一次。
      boolean deliveryRetried = false;
      for (int attempt = 0; attempt < 3; attempt++) {
        int phases = 1;
        boolean replan;
        do {
          replan = false;
          if (phases > 3) {
            throw new IllegalStateException("Native external resolution did not settle");
          }
          answerRef.set(null);
          pausedRef.set(null);
          bridgedPending.set(null);
          bridgedUnknown.set(null);
          external.set(false);
          List<Msg> nextInput;
          try {
            Map<String, String> systemDecisions = documentCandidates.systemDecisions(lease);
            List<Msg> resumeInput = messages;
            nextInput =
                fence.fenced(
                    lease,
                    () -> approvalResumption.input(lease, guarded, resumeInput, systemDecisions));
          } catch (ApprovalRequiredException stillPending) {
            return new EngineRunResult.PausedForDecision(null, null, "等待用户确认挂起提案。");
          }
          ctx.put(TrustedAskResumption.class, TrustedAskResumption.from(nextInput));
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
          try {
            harness
                .streamEvents(nextInput, ctx)
                .subscribeOn(agentBlockingScheduler)
                .publishOn(agentBlockingScheduler, 1)
                .takeUntilOther(cancellation)
                .doOnNext(
                    guardedEvents(
                        session,
                        event -> {
                          recovery.observe(event);
                          consume(event, runInput, control, stream, answerRef, pausedRef, external);
                        }))
                .contextWrite(Context.of("reactor.onErrorDropped.local", droppedErrorHandler))
                .blockLast(phaseDeadline(lease));
            phases++;
          } catch (RuntimeException failure) {
            EngineRunResult stopped =
                stoppedAfterFailure(
                    failure,
                    control,
                    deliveryCheck,
                    stoppedForToolOutcome(
                        pausedRef.get(), bridgedPending.get(), bridgedUnknown.get()));
            if (stopped != null) {
              return stopped;
            }
            AgentPrompt instruction = recovery.replanInstructionOrThrow(failure, external.get());
            // AgentScope 已保存安全上下文。另开一次框架调用，丢弃截断回合的累积器。
            recovery.disable();
            replan = true;
            stream.boundary();
            recovery.closePartialAnswer(streams);
            settlementFeedback.request(instruction.text());
            messages = new ArrayList<>();
            log.info("Agent 输出截断后重新规划：taskId={}, runId={}", lease.taskId(), lease.runId());
          }
        } while (external.get() || replan);

        // 4. 按优先级收敛结果：未知外部操作 > 挂起审批/澄清 > 阶段性交付检查 > 正常返回候选答复。
        EngineRunResult stopped =
            stoppedForToolOutcome(pausedRef.get(), bridgedPending.get(), bridgedUnknown.get());
        if (stopped != null) {
          return stopped;
        }
        if (answerRef.get() != null && deliveryCheck != null) {
          DeliveryAssessment progress = deliveryCheck.get();
          EngineRunResult committed = stoppedForDeliveryOutcome(progress);
          if (committed != null) {
            return committed;
          }
          if (progress != null
              && progress.verdict() == DeliveryVerdict.NEEDS_WORK
              && !deliveryRetried) {
            deliveryRetried = true;
            recovery.disable();
            streams.retryAnswer(lease);
            settlementFeedback.request(progress.retryInstruction());
            messages = new ArrayList<>();
            continue;
          }
        }
        return new EngineRunResult.Completed(answerRef.get(), List.of());
      }
      throw new IllegalStateException("Execution delivery loop did not settle");
    }
  }

  private static EngineRunResult stoppedForToolOutcome(
      EngineRunResult.PausedForDecision paused,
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

  private static EngineRunResult stoppedAfterFailure(
      RuntimeException failure,
      RunControl control,
      Supplier<DeliveryAssessment> deliveryCheck,
      EngineRunResult toolOutcome) {
    if (!control.keepRunning()) {
      throw failure;
    }
    if (toolOutcome instanceof EngineRunResult.OutcomeUnknown) {
      return toolOutcome;
    }
    EngineRunResult committed =
        deliveryCheck != null && modelTermination(failure) != null
            ? stoppedForDeliveryOutcome(deliveryCheck.get())
            : null;
    return toolOutcome != null && !(committed instanceof EngineRunResult.Failed)
        ? toolOutcome
        : committed;
  }

  private static EngineRunResult stoppedForDeliveryOutcome(DeliveryAssessment assessment) {
    if (assessment == null) {
      return null;
    }
    String unknown = TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode();
    if (unknown.equals(assessment.blockerCode())) {
      return new EngineRunResult.Failed(unknown, null, null);
    }
    if (assessment.isAwaitingDecision()) {
      return new EngineRunResult.PausedForDecision(null, null, "存在待用户确认的正式提案。");
    }
    return null;
  }

  private static IncompleteModelOutputException modelTermination(Throwable failure) {
    for (int depth = 0; failure != null && depth < 8; depth++, failure = failure.getCause()) {
      if (failure instanceof IncompleteModelOutputException incomplete) {
        return incomplete;
      }
    }
    return null;
  }

  private final class TruncationRecovery {
    /** 当前目标修订对应的框架检查点。 */
    private final FencedAgentStateStore guarded;

    /** 用于检查点和流写入的当前租约。 */
    private final RunLease lease;

    /** 当前运行最近一次成功的工具调用 ID。 */
    private final AtomicReference<String> completedTool = new AtomicReference<>();

    /** 第一次调用可通过检查点中相同的最后一条用户消息验证，不重新添加输入。 */
    private final String initialGoalId;

    /** 只有本次首轮可使用初始目标检查点；其它回合必须有已经确认的工具回执。 */
    private final AtomicInteger modelCalls = new AtomicInteger();

    /** 截断回合是否推送过需要关闭的答复流。 */
    private final AtomicBoolean streamingAnswer = new AtomicBoolean();

    /** 已使用一次恢复，或当前执行不启用自动恢复。 */
    private boolean disabled;

    /** 纯文本重新规划只适用于没有其他必选交付项的普通会话。 */
    private final boolean answerOnly;

    private TruncationRecovery(FencedAgentStateStore guarded, RunInput input, Msg initialGoal) {
      this.guarded = guarded;
      this.initialGoalId = initialGoal.getId();
      this.lease = input.lease();
      this.disabled = input.workflow() != null;
      this.answerOnly =
          input.deliveryRequirements().stream()
              .noneMatch(item -> item.required() && item.deliveryKind() != DeliveryKind.ANSWER);
    }

    private void observe(AgentEvent event) {
      if (event instanceof ToolResultEndEvent tool && tool.getState() == ToolResultState.SUCCESS) {
        completedTool.set(tool.getToolCallId());
      } else if (event instanceof ModelCallStartEvent) {
        modelCalls.incrementAndGet();
        streamingAnswer.set(false);
      } else if (event instanceof TextBlockDeltaEvent) {
        streamingAnswer.set(true);
      }
    }

    private void disable() {
      disabled = true;
    }

    private void closePartialAnswer(TaskStreamStore streams) {
      if (streamingAnswer.get()) {
        streams.retryAnswer(lease);
      }
    }

    private AgentPrompt replanInstructionOrThrow(RuntimeException failure, boolean external) {
      AgentPrompt instruction = external ? null : replanInstruction(failure);
      if (instruction == null) {
        throw failure;
      }
      return instruction;
    }

    private AgentPrompt replanInstruction(Throwable failure) {
      String completedToolId = completedTool.get();
      if (disabled || ModelRequestObservation.settlementFailed(failure)) {
        return null;
      }
      IncompleteModelOutputException incomplete = modelTermination(failure);
      if (incomplete == null
          || incomplete.getReason() != IncompleteModelOutputException.Reason.MAX_TOKENS) {
        return null;
      }
      AgentPrompt instruction = null;
      if (incomplete.isToolOutput()) {
        if (completedToolId != null) {
          instruction = AgentPrompt.TRUNCATED_TOOL_RECOVERY;
        }
      } else if (answerOnly
          && streamingAnswer.get()
          && (completedToolId != null || modelCalls.get() == 1)) {
        instruction = AgentPrompt.TRUNCATED_ANSWER_RECOVERY;
      }
      return instruction != null && safeReplanCheckpoint(completedToolId) && hasRecoveryBudget()
          ? instruction
          : null;
    }

    private boolean hasRecoveryBudget() {
      ExecutionBudgetRemaining remaining = budgets.remaining(lease);
      if (remaining.activeMillis() < ModelExecutionOptions.MIN_ACTIVE_MILLIS
          || remaining.modelRequests() < 1) {
        return false;
      }
      ModelExecutionOptions current =
          modelSelections.initialOptions(lease.ownerId(), lease.conversationId());
      return budgets.canReserveOutputTokens(lease, current.maxOutputTokens());
    }

    private boolean safeReplanCheckpoint(String completedToolId) {
      return fence.fenced(
          lease,
          () ->
              guarded
                  .get(lease.ownerId(), lease.runId(), "agent_state", AgentState.class)
                  .map(AgentState::getContext)
                  .filter(
                      context -> MessageUtils.extractPendingToolCalls(context, "DontsKb").isEmpty())
                  .filter(context -> matchesCheckpoint(context, completedToolId))
                  .isPresent());
    }

    private boolean matchesCheckpoint(List<Msg> context, String completedToolId) {
      if (completedToolId == null) {
        return !context.isEmpty()
            && context.getLast().getRole() == MsgRole.USER
            && initialGoalId.equals(context.getLast().getId());
      }
      return context.stream()
          .flatMap(msg -> msg.getContentBlocks(ToolResultBlock.class).stream())
          .anyMatch(
              result ->
                  completedToolId.equals(result.getId())
                      && result.getState() == ToolResultState.SUCCESS);
    }
  }

  private Duration phaseDeadline(RunLease lease) {
    return budgets.remaining(lease).phaseDeadline();
  }

  private Consumer<AgentEvent> guardedEvents(DemandSandbox session, Consumer<AgentEvent> consumer) {
    return event -> {
      if (session != null) {
        session.throwIfFailed();
      }
      consumer.accept(event);
    };
  }

  private FencedAgentStateStore executionState(RunLease lease, DemandSandbox session) {
    Runnable executionGuard =
        session == null ? () -> {} : () -> sandboxExecution.authorize(lease, session);
    return new FencedAgentStateStore(agentStateStore, fence, lease, executionGuard);
  }

  private ArrayList<Msg> initialInput(RunInput runInput, DemandSandbox session) {
    RunLease lease = runInput.lease();
    CapabilitySnapshot snapshot = runInput.capabilities();
    ArrayList<Msg> input = new ArrayList<>();
    if (!agentStateStore.exists(lease.ownerId(), FencedAgentStateStore.checkpointId(lease))) {
      addInitialContext(input, runInput);
      input.addAll(outputInputs.load(lease, snapshot.inputOutputs()));
    }
    if (runInput.previousOutput() != null && !runInput.previousOutput().isBlank()) {
      Msg previousOutput =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.PREVIOUS_OUTPUT, runInput.previousOutput()))
              .build();
      input.add(previousOutput);
    }
    List<MaterialView> materials = materialStore.materialViews(lease);
    if (!materials.isEmpty()) {
      Msg context =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.MATERIAL_CONTEXT, materials))
              .build();
      input.add(context);
    }
    if (session != null
        && session.getInputs() != null
        && !session.getInputs().equals(ExecutionInputs.empty())) {
      Msg executionInputs =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.EXECUTION_INPUTS, session.getInputs()))
              .build();
      input.add(executionInputs);
    }
    List<Map<String, Object>> pinnedSkills =
        snapshot.skills().stream()
            .filter(FrozenSkill::pinned)
            .map(
                skill ->
                    Map.<String, Object>of(
                        "name", skill.name(), "description", skill.description()))
            .toList();
    if (!pinnedSkills.isEmpty()) {
      Msg pinned =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.PINNED_SKILLS, pinnedSkills))
              .build();
      input.add(pinned);
    }
    addRequestedFiles(input, runInput.deliveryRequirements());
    addRequestedDraft(input, snapshot.documentDraft());
    Msg goal = Msg.builder().role(MsgRole.USER).textContent(runInput.goal()).build();
    input.add(goal);
    return input;
  }

  private void addInitialContext(List<Msg> input, RunInput runInput) {
    if (runInput.history() != null) {
      if (!runInput.history().recap().isEmpty()) {
        Msg recap =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent(
                    PromptContextData.render(AgentPrompt.HISTORY_RECAP, runInput.history().recap()))
                .build();
        input.add(recap);
      }
      for (ConversationExchange exchange : runInput.history().exchanges()) {
        Msg question = Msg.builder().role(MsgRole.USER).textContent(exchange.question()).build();
        input.add(question);
        if (exchange.answer() != null && !exchange.answer().isBlank()) {
          Msg answer = Msg.builder().role(MsgRole.ASSISTANT).textContent(exchange.answer()).build();
          input.add(answer);
        }
        if (exchange.status() != null && !"completed".equals(exchange.status())) {
          Map<String, Object> state = new LinkedHashMap<>();
          state.put("status", exchange.status());
          if (exchange.reason() != null) {
            state.put("reason", exchange.reason());
          }
          Msg outcome =
              Msg.builder()
                  .role(MsgRole.USER)
                  .textContent("以上历史任务的已记录状态（数据）：" + JsonUtils.toJson(state))
                  .build();
          input.add(outcome);
        }
      }
      if (runInput.history().omitted() > 0) {
        Msg omitted =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent("历史窗口省略 " + runInput.history().omitted() + " 轮完整问答（数量或字符上限）。")
                .build();
        input.add(omitted);
      }
      if (!runInput.visibleRefs().isEmpty()) {
        Msg facts =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent(
                    PromptContextData.render(AgentPrompt.WORKING_SET, runInput.visibleRefs()))
                .build();
        input.add(facts);
      }
    }
  }

  private static void addRequestedDraft(List<Msg> input, DocumentDraftRequest draft) {
    if (draft == null) {
      return;
    }
    String instruction =
        DocumentDraftRequest.CREATE.equals(draft.kind())
            ? "本轮需要新建文章草稿。用 prepare_document_create 构建候选稿，再用 apply_document_candidate 提交用户审阅。"
            : "本轮需要增补已选文章 "
                + draft.documentId()
                + " 的 r"
                + draft.baseRevision()
                + "。保留原正文，用 prepare_document_edit 准备插入操作，再用 apply_document_candidate 提交用户审阅。";
    Msg request = Msg.builder().role(MsgRole.USER).textContent(instruction).build();
    input.add(request);
  }

  private static void addRequestedFiles(List<Msg> input, List<DeliveryRequirement> requirements) {
    List<String> requestedFiles =
        requirements.stream()
            .filter(OutputRequirement.class::isInstance)
            .map(OutputRequirement.class::cast)
            .filter(DeliveryRequirement::required)
            .map(output -> output.expectedPath() == null ? output.label() : output.expectedPath())
            .toList();
    if (!requestedFiles.isEmpty()) {
      Msg requestedOutputs =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.REQUESTED_OUTPUTS, requestedFiles))
              .build();
      input.add(requestedOutputs);
    }
  }

  private HarnessAgent harness(
      SelectedTaskModel model,
      RunInput runInput,
      RunControl control,
      FencedAgentStateStore guarded,
      DemandSandbox session,
      AtomicReference<ToolOutcome.AwaitingDecision<?>> bridgedPending,
      AtomicReference<ToolOutcome.OutcomeUnknown<?>> bridgedUnknown) {
    RunLease lease = runInput.lease();
    CapabilitySnapshot snapshot = runInput.capabilities();
    Set<String> dispatchedNames =
        toolDispatcher == null ? Set.of() : toolDispatcher.registeredNames();
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            runInput.policy(),
            snapshot,
            control::keepRunning,
            agentBlockingScheduler,
            personalMemory,
            dispatchedNames);
    if (session != null) {
      execution.onSkillAccessed(session::notifySkillAccessed);
    }
    List<AgentSkillRepository> skillRepositories = skillRepositories(lease, snapshot, session);
    Toolkit toolkit =
        unifiedToolkit(lease, control, snapshot, session, bridgedPending, bridgedUnknown);
    if (snapshot.toolNames().contains(AgentToolNames.DELEGATE_TASKS)) {
      toolkit.registerAgentTool(
          delegateTasks.tool(lease, snapshot, control, model.forDelegation()));
    }
    if (session != null) {
      return sandboxExecution.harness(
          model,
          guarded,
          toolkit,
          execution,
          lease,
          session,
          control::keepRunning,
          snapshot,
          skillRepositories);
    }
    return HarnessFactory.agent(model, guarded, toolkit, execution, skillRepositories, snapshot);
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
    if (artifacts == null && session != null) {
      artifacts = artifactTools.toolkit(lease, active, snapshot.artifactKinds());
    }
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
      AtomicReference<EngineRunResult.PausedForDecision> paused,
      AtomicBoolean external) {
    RunLease lease = runInput.lease();
    // 1. 非增量控制事件前先刷新流式输出边界，保证事件时序严格有序。
    if (!(event instanceof TextBlockDeltaEvent) && !(event instanceof ThinkingBlockDeltaEvent)) {
      stream.boundary();
    }
    if (event instanceof ModelCallStartEvent) {
      history.progress(lease, "model");
    } else if (event instanceof ToolCallStartEvent tool
        && AgentToolCatalog.allows(tool.getToolCallName())) {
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
      prepareApproval(pending, runInput, control, paused, external);
    } else if (event instanceof RequireExternalExecutionEvent pending) {
      handleExternalExecution(pending, lease, paused, external);
    } else if (event instanceof AllToolsDeniedEvent denied
        && trustedValidationDenial(lease, denied)) {
      // 可信系统校验拒绝的诊断已写回框架；允许原生循环继续修正，不能当作用户批准。
    } else if (event.getType() == AgentEventType.EXCEED_MAX_ITERS
        || event.getType() == AgentEventType.ALL_TOOLS_DENIED
        || event.getType() == AgentEventType.REQUIRE_USER_CONFIRM
        || event.getType() == AgentEventType.REQUIRE_EXTERNAL_EXECUTION) {
      throw new IllegalStateException("Unsupported execution outcome");
    }
  }

  private boolean trustedValidationDenial(RunLease lease, AllToolsDeniedEvent event) {
    if (event.getDeniedToolCalls().isEmpty()) {
      return false;
    }
    Map<String, String> decisions = documentCandidates.systemDecisions(lease);
    return event.getDeniedToolCalls().stream()
        .allMatch(
            call ->
                call.getName().equals(DocumentTool.REQUEST.getCode())
                    && decisions.containsKey(call.getId()));
  }

  private void prepareApproval(
      RequireUserConfirmEvent pending,
      RunInput runInput,
      RunControl control,
      AtomicReference<EngineRunResult.PausedForDecision> paused,
      AtomicBoolean external) {
    RunLease lease = runInput.lease();
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (call.getName().equals(McpActionTools.PREPARE)
          || call.getName().equals(McpActionTools.REQUEST_ACCESS)) {
        ProposalSummary proposal =
            call.getName().equals(McpActionTools.PREPARE)
                ? actionTools.prepare(lease, call)
                : actionTools.requestAccess(lease, call);
        paused.compareAndSet(
            null,
            new EngineRunResult.PausedForDecision(
                proposal.id(), proposal.kind(), proposal.summary()));
      } else if (call.getName().equals(CaptureTools.CREATE)) {
        Optional<ProposalSummary> waiting = captureTools.prepareForDecision(lease, call);
        if (waiting.isEmpty()) {
          external.set(true);
        } else {
          ProposalSummary proposal = waiting.get();
          paused.compareAndSet(
              null,
              new EngineRunResult.PausedForDecision(
                  proposal.id(), proposal.kind(), proposal.summary()));
        }
      } else if (DocumentTool.REQUEST.getCode().equals(call.getName())) {
        prepareCandidateApproval(runInput, control, call, paused, external);
      } else {
        throw new IllegalStateException("Tool ACL denied");
      }
    }
  }

  private void prepareCandidateApproval(
      RunInput runInput,
      RunControl control,
      ToolUseBlock call,
      AtomicReference<EngineRunResult.PausedForDecision> paused,
      AtomicBoolean external) {
    ToolOutcome<?> outcome =
        toolDispatcher.dispatch(
            runInput.lease(),
            runInput.capabilities(),
            call.getId(),
            call.getName(),
            call.getInput(),
            control,
            false);
    switch (outcome) {
      case ToolOutcome.AwaitingDecision<?> waiting ->
          paused.compareAndSet(
              null,
              new EngineRunResult.PausedForDecision(
                  waiting.proposalId(), waiting.proposalKind(), waiting.summary()));
      case ToolOutcome.NeedsCorrection<?> correction -> external.set(true);
      case ToolOutcome.Failed<?> failure
          when failure.category() == ToolFailureCategory.BUDGET_EXHAUSTED ->
          throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      default -> throw new IllegalStateException("Unexpected document approval tool outcome");
    }
  }

  private void handleExternalExecution(
      RequireExternalExecutionEvent pending,
      RunLease lease,
      AtomicReference<EngineRunResult.PausedForDecision> paused,
      AtomicBoolean external) {
    boolean waitingUserInput = false;
    boolean hasOtherExternal = false;
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (UserInputTools.ASK_USER.equals(call.getName())) {
        if (userInputTools != null && userInputTools.needsUserResponse(lease, call)) {
          waitingUserInput = true;
          userInputTools
              .findProposal(lease, call.getId())
              .ifPresent(
                  proposal ->
                      paused.compareAndSet(
                          null,
                          new EngineRunResult.PausedForDecision(
                              proposal.id(), proposal.kind(), proposal.summary())));
        } else {
          hasOtherExternal = true;
        }
      } else {
        hasOtherExternal = true;
      }
    }
    if (waitingUserInput) {
      paused.compareAndSet(null, new EngineRunResult.PausedForDecision(null, null, "等待用户补充确认。"));
    } else if (hasOtherExternal) {
      external.set(true);
    }
  }
}
