package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.content.dto.CandidateDecision;
import com.donts.backend.agent.application.content.dto.CandidateSettlement;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.AgentExecutionOutcome;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskRuntimeContext;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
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
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.*;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.Model;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.sandbox.SandboxContext;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.util.context.Context;

@Slf4j
@Component
public class AgentScopeEngine implements AgentEngine {
  /** 候选及作品均已收口。 */
  private static final String SETTLEMENT_CLEAR = "clear";

  /**
   * 本模块的服务端配置，模型和工具不能改写。
   */
  private final AgentModelProperties properties;

  /**
   * 用户主动确认的个人记忆存储，每次模型请求重新读取。
   */
  private final PersonalMemoryStore personalMemory;

  /**
   * 本人知识检索与冻结材料读取工具。
   */
  private final KnowledgeTools knowledgeTools;

  /**
   * 任务授权范围内的只读远程查询工具。
   */
  private final McpTools mcpTools;

  /**
   * 只能生成远程操作提案的工具适配。
   */
  private final McpActionTools actionTools;

  /**
   * 可修正候选、真实检查与唯一文章批准入口。
   */
  private final CandidateTools candidateTools;

  /**
   * 受控作品与源码工具。
   */
  private final ArtifactTools artifactTools;

  /**
   * 收集材料读取及新建条目提案工具。
   */
  private final CaptureTools captureTools;

  /**
   * 按配置装配的联网工具与持久研究完成检查。
   */
  private final TavilyTools tavilyTools;

  /**
   * 将产品审批决议与正式回执接回框架断点。
   */
  private final ApprovalResumption approvalResumption;

  /**
   * 框架状态的持久化存储，执行时另加租约隔离。
   */
  private final AgentStateStore agentStateStore;

  /**
   * 保存任务进度，并管理执行租约和预算。
   */
  private final TaskRuntimeContext tasks;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  /**
   * 通过官方公开Builder装配模型。
   */
  private final AgentModelFactory modelFactory;

  /**
   * 显式授权任务的远端沙箱生命周期与作品交付。
   */
  private final SandboxExecution sandboxExecution;

  /** 受理时冻结的任务能力。 */
  private final CapabilityStore capabilities;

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

  public AgentScopeEngine(
      AgentModelProperties properties,
      PersonalMemoryStore personalMemory,
      KnowledgeTools knowledgeTools,
      McpTools mcpTools,
      McpActionTools actionTools,
      CandidateTools candidateTools,
      ArtifactTools artifactTools,
      CaptureTools captureTools,
      TavilyTools tavilyTools,
      ApprovalResumption approvalResumption,
      AgentStateStore agentStateStore,
      TaskRuntimeContext tasks,
      Scheduler agentBlockingScheduler,
      AgentModelFactory modelFactory,
      SandboxExecution sandboxExecution,
      CapabilityStore capabilities,
      TaskModelSelections modelSelections,
      AgentModelGate modelGate,
      ToolResultProjection resultProjection,
      ResultReadTool resultReadTool,
      AgentSkills agentSkills) {
    this(
        properties,
        personalMemory,
        knowledgeTools,
        mcpTools,
        actionTools,
        candidateTools,
        artifactTools,
        captureTools,
        tavilyTools,
        approvalResumption,
        agentStateStore,
        tasks,
        agentBlockingScheduler,
        modelFactory,
        sandboxExecution,
        capabilities,
        modelSelections,
        modelGate,
        resultProjection,
        resultReadTool,
        agentSkills,
        null);
  }

  @Autowired
  public AgentScopeEngine(
      AgentModelProperties properties,
      PersonalMemoryStore personalMemory,
      KnowledgeTools knowledgeTools,
      McpTools mcpTools,
      McpActionTools actionTools,
      CandidateTools candidateTools,
      ArtifactTools artifactTools,
      CaptureTools captureTools,
      TavilyTools tavilyTools,
      ApprovalResumption approvalResumption,
      AgentStateStore agentStateStore,
      TaskRuntimeContext tasks,
      Scheduler agentBlockingScheduler,
      AgentModelFactory modelFactory,
      SandboxExecution sandboxExecution,
      CapabilityStore capabilities,
      TaskModelSelections modelSelections,
      AgentModelGate modelGate,
      ToolResultProjection resultProjection,
      ResultReadTool resultReadTool,
      AgentSkills agentSkills,
      UserInputTools userInputTools) {
    this.properties = properties;
    this.personalMemory = personalMemory;
    this.knowledgeTools = knowledgeTools;
    this.mcpTools = mcpTools;
    this.actionTools = actionTools;
    this.candidateTools = candidateTools;
    this.artifactTools = artifactTools;
    this.captureTools = captureTools;
    this.tavilyTools = tavilyTools;
    this.approvalResumption = approvalResumption;
    this.agentStateStore = agentStateStore;
    this.tasks = tasks;
    this.agentBlockingScheduler = agentBlockingScheduler;
    this.modelFactory = modelFactory;
    this.sandboxExecution = sandboxExecution;
    this.capabilities = capabilities;
    this.modelSelections = modelSelections;
    this.modelGate = modelGate;
    this.resultProjection = resultProjection;
    this.resultReadTool = resultReadTool;
    this.agentSkills = agentSkills;
    this.userInputTools = userInputTools;
  }

  @Override
  public AgentExecutionOutcome execute(
      ExecutionLease lease, Consumer<String> delta, BooleanSupplier keepRunning) {
    CapabilitySnapshot snapshot =
        capabilities
            .find(lease.ownerId(), lease.taskId())
            .orElseThrow(() -> new IllegalStateException("Missing task capability snapshot"));
    if (!snapshot.taskId().equals(lease.taskId())
        || snapshot.kind() != TaskKind.AGENT
        || lease.requireKind() != TaskKind.AGENT
        || snapshot.admissionGoalRevision() > lease.goalRevision()
        || lease.policy() == null) {
      throw new IllegalStateException("Invalid task execution snapshot");
    }
    TaskToolCatalog.expected(snapshot);
    if (!snapshot.sandboxEnabled()) {
      return executeLease(lease, delta, keepRunning, null, snapshot);
    }
    try (SandboxLeaseWatch watch = new SandboxLeaseWatch(keepRunning);
        DemandSandbox session = sandboxExecution.demand(lease, snapshot)) {
      boolean cleanPause = false;
      try {
        AgentExecutionOutcome outcome =
            executeLease(
                lease,
                delta,
                () -> {
                  if (!keepRunning.getAsBoolean()) {
                    return false;
                  }
                  sandboxExecution.authorize(lease, session);
                  return true;
                },
                session,
                snapshot);
        cleanPause = true;
        return outcome;
      } catch (ApprovalRequiredException approval) {
        cleanPause = true;
        throw approval;
      } finally {
        try {
          sandboxExecution.finish(lease, session);
        } catch (Exception stopped) {
          cleanPause = false;
          /* 失租、撤销或停止时不提交新检查点，远端仍由外层强制关闭。 */
        }
        if (cleanPause && keepRunning.getAsBoolean()) {
          try {
            session.parkIdle(lease, Duration.ofMinutes(5));
          } catch (RuntimeException ignored) {
            /* 热保持失败时由 try-with-resources 正常关闭远端实例。 */
          }
        }
      }
    }
  }

  private AgentExecutionOutcome executeLease(
      ExecutionLease lease,
      Consumer<String> delta,
      BooleanSupplier keepRunning,
      DemandSandbox session,
      CapabilitySnapshot snapshot) {
    SelectedTaskModel selected =
        new SelectedTaskModel(
            Objects.requireNonNull(modelSelections),
            modelFactory,
            lease,
            resultProjection,
            snapshot.toolNames().contains(ResultReadTool.NAME));
    selected.setModelGate(modelGate);
    Model model = selected;
    // 1. 按请求选择模型并装饰预算与实时记忆；断点恢复时避免重复注入历史。
    ArrayList<Msg> input = initialInput(lease, session, snapshot);
    AtomicReference<String> result = new AtomicReference<String>();
    AtomicBoolean approval = new AtomicBoolean();
    AtomicBoolean external = new AtomicBoolean();
    FencedAgentStateStore guarded = executionState(lease, session);
    // 2. 只装配任务能力快照允许的工具与权限，所有框架状态写入受当前租约隔离。
    try (HarnessAgent harness = harness(model, lease, keepRunning, guarded, session, snapshot)) {
      RuntimeContext ctx =
          RuntimeContext.builder().userId(lease.ownerId()).sessionId(lease.runId()).build();
      SettlementFeedback.Signal settlementFeedback = new SettlementFeedback.Signal();
      ctx.put(SettlementFeedback.Signal.class, settlementFeedback);
      if (session != null) {
        SandboxContext sandboxContext = SandboxContext.builder().externalSandbox(session).build();
        ctx.put(SandboxContext.class, sandboxContext);
      }
      Mono<Object> cancellation =
          Flux.interval(Duration.ofSeconds(1))
              .publishOn(agentBlockingScheduler, 1)
              .filter(ignored -> !keepRunning.getAsBoolean())
              .next()
              .flatMap(ignored -> Mono.error(new CancellationException()));
      // 3. 恢复产品审批和正式外部回执；每次交付最多推进三个框架阶段。
      boolean approvalRetried = false;
      for (int attempt = 0; attempt < 3; attempt++) {
        int phases = 0;
        do {
          if (++phases > 3) {
            throw new IllegalStateException("Native external resolution did not settle");
          }
          result.set(null);
          external.set(false);
          Map<String, String> systemDecisions = candidateTools.systemDecisions(lease);
          List<Msg> resumeInput = input;
          List<Msg> nextInput =
              tasks.fenced(
                  lease,
                  () -> approvalResumption.input(lease, guarded, resumeInput, systemDecisions));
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
          harness
              .streamEvents(nextInput, ctx)
              .subscribeOn(agentBlockingScheduler)
              .publishOn(agentBlockingScheduler, 1)
              .takeUntilOther(cancellation)
              .doOnNext(
                  guardedEvents(
                      session, event -> consume(event, lease, delta, result, approval, external)))
              .contextWrite(Context.of("reactor.onErrorDropped.local", droppedErrorHandler))
              .blockLast(phaseDeadline(lease, session));
        } while (external.get());
        if (approval.get()) {
          throw new ApprovalRequiredException();
        }
        if (result.get() != null) {
          tavilyTools.requireSettled(lease);
          CandidateSettlement settlement = settlement(lease);
          if (needsApprovalRetry(settlement, approvalRetried)) {
            approvalRetried = true;
            tasks.retryAnswer(lease);
            settlementFeedback.request();
            input = new ArrayList<>();
            continue;
          }
          if (!SETTLEMENT_CLEAR.equals(settlement.status())) {
            return AgentExecutionOutcome.fromSettlement(result.get(), settlement);
          }
        }
        return AgentExecutionOutcome.fromSettlement(
            result.get(), new CandidateSettlement(SETTLEMENT_CLEAR, null));
      }
      throw new IllegalStateException("Settlement did not complete");
    }
  }

  private static boolean needsApprovalRetry(CandidateSettlement settlement, boolean retried) {
    return !retried && "needs_approval".equals(settlement.status());
  }

  private CandidateSettlement settlement(ExecutionLease lease) {
    CandidateSettlement candidate = candidateTools.settlement(lease);
    CandidateSettlement artifact = artifactTools.settlement(lease);
    for (String status : List.of("incomplete", "needs_correction", "needs_approval")) {
      if (status.equals(candidate.status())) {
        return candidate;
      }
      if (status.equals(artifact.status())) {
        return artifact;
      }
    }
    return new CandidateSettlement(SETTLEMENT_CLEAR, null);
  }

  private Duration phaseDeadline(ExecutionLease lease, DemandSandbox session) {
    return tasks.remaining(lease).phaseDeadline();
  }

  private Consumer<AgentEvent> guardedEvents(DemandSandbox session, Consumer<AgentEvent> consumer) {
    return event -> {
      if (session != null) {
        session.throwIfFailed();
      }
      consumer.accept(event);
    };
  }

  private FencedAgentStateStore executionState(ExecutionLease lease, DemandSandbox session) {
    Runnable executionGuard =
        session == null ? () -> {} : () -> sandboxExecution.authorize(lease, session);
    return new FencedAgentStateStore(agentStateStore, tasks, lease, executionGuard);
  }

  private ArrayList<Msg> initialInput(
      ExecutionLease lease, DemandSandbox session, CapabilitySnapshot snapshot) {
    ArrayList<Msg> input = new ArrayList<Msg>();
    boolean restored =
        agentStateStore.exists(lease.ownerId(), FencedAgentStateStore.checkpointId(lease));
    if (!restored) {
      for (ConversationExchange exchange : lease.history().exchanges()) {
        Msg question = Msg.builder().role(MsgRole.USER).textContent(exchange.question()).build();
        input.add(question);
        if (exchange.answer() != null && !exchange.answer().isBlank()) {
          Msg answer = Msg.builder().role(MsgRole.ASSISTANT).textContent(exchange.answer()).build();
          input.add(answer);
        }
        if (exchange.status() != null && !"completed".equals(exchange.status())) {
          Map<String, Object> state = new java.util.LinkedHashMap<>();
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
      if (lease.history().omitted() > 0) {
        Msg omitted =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent("历史窗口省略 " + lease.history().omitted() + " 轮完整问答（数量或字符上限）。")
                .build();
        input.add(omitted);
      }
      if (lease.workingSet() != null
          && (!lease.workingSet().entries().isEmpty() || lease.workingSet().omitted() > 0)) {
        Msg facts =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent(PromptContextData.render(AgentPrompt.WORKING_SET, lease.workingSet()))
                .build();
        input.add(facts);
      }
    }
    if (!lease.previousOutput().isBlank()) {
      Msg previousOutput =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  PromptContextData.render(AgentPrompt.PREVIOUS_OUTPUT, lease.previousOutput()))
              .build();
      input.add(previousOutput);
    }
    List<MaterialView> materials = tasks.materialViews(lease);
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
        snapshot == null
            ? List.of()
            : snapshot.skills().stream()
                .filter(FrozenSkill::pinned)
                .map(
                    skill ->
                        Map.<String, Object>of(
                            "name", skill.name(),
                            "description", skill.description()))
                .toList();
    if (!pinnedSkills.isEmpty()) {
      Msg pinned =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(PromptContextData.render(AgentPrompt.PINNED_SKILLS, pinnedSkills))
              .build();
      input.add(pinned);
    }
    Msg goal = Msg.builder().role(MsgRole.USER).textContent(lease.goal()).build();
    input.add(goal);
    return input;
  }

  private HarnessAgent harness(
      Model model,
      ExecutionLease lease,
      BooleanSupplier keepRunning,
      FencedAgentStateStore guarded,
      DemandSandbox session,
      CapabilitySnapshot snapshot) {
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(
            tasks, lease, keepRunning, agentBlockingScheduler, personalMemory);
    execution.allowResultReader(
        snapshot.toolNames().contains(AgentTool.READ_EXECUTION_RESULT.getCode()));
    if (session != null) {
      execution.onSkillAccessed(session::notifySkillAccessed);
    }
    List<AgentSkillRepository> skillRepositories = skillRepositories(lease, snapshot, session);
    if (session != null) {
      return sandboxExecution.harness(
          model,
          guarded,
          unifiedToolkit(lease, keepRunning, snapshot, session),
          execution,
          lease,
          session,
          keepRunning,
          snapshot,
          skillRepositories);
    }
    return HarnessFactory.agent(
        model,
        guarded,
        unifiedToolkit(lease, keepRunning, snapshot, null),
        execution,
        skillRepositories,
        snapshot);
  }

  private List<AgentSkillRepository> skillRepositories(
      ExecutionLease lease, CapabilitySnapshot snapshot, DemandSandbox session) {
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
      ExecutionLease lease,
      BooleanSupplier active,
      CapabilitySnapshot snapshot,
      DemandSandbox session) {
    Toolkit toolkit = knowledgeTools.toolkit(lease);
    Toolkit candidates =
        session == null
            ? candidateTools.toolkit(lease, active)
            : candidateTools.toolkit(lease, active, session);
    if (candidates == null && session != null) {
      candidates = candidateTools.toolkit(lease, active);
    }
    Toolkit artifacts =
        session == null
            ? artifactTools.toolkit(lease, active, snapshot.artifactKinds())
            : artifactTools.toolkit(lease, active, snapshot.artifactKinds(), session);
    if (artifacts == null && session != null) {
      artifacts = artifactTools.toolkit(lease, active, snapshot.artifactKinds());
    }
    List<Toolkit> sources =
        List.of(
            candidates,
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
    for (String name : Set.copyOf(toolkit.getToolNames())) {
      if (!snapshot.toolNames().contains(name)) {
        toolkit.removeTool(name);
      }
    }
    return toolkit;
  }

  private void consume(
      AgentEvent event,
      ExecutionLease lease,
      Consumer<String> delta,
      AtomicReference<String> result,
      AtomicBoolean approval,
      AtomicBoolean external) {
    // 流片段仅用于展示；只有最终结果事件构成交付候选，审批事件只准备产品提案。
    streamBoundary(event, delta);
    if (event instanceof ModelCallStartEvent) {
      tasks.progress(lease, "model");
    } else if (event instanceof ToolCallStartEvent tool
        && AgentToolCatalog.allows(lease.requireKind(), tool.getToolCallName())) {
      tasks.progress(lease, "preparing:" + tool.getToolCallName());
    } else if (event instanceof ThinkingBlockDeltaEvent thinking) {
      streamThinking(lease, delta, thinking.getDelta());
    } else if (event instanceof TextBlockDeltaEvent text) {
      delta.accept(text.getDelta());
    } else if (event instanceof AgentResultEvent answer) {
      Object status = answer.getResult().getMetadata().get("openai.response.status");
      if (status != null && !"completed".equals(status)) {
        throw new IllegalStateException("Provider result is not completed");
      }
      result.set(answer.getResult().getTextContent());
    } else if (event instanceof RequireUserConfirmEvent pending) {
      prepareApproval(pending, lease, approval, external);
    } else if (event instanceof RequireExternalExecutionEvent pending) {
      handleExternalExecution(pending, lease, approval, external);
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

  private void streamBoundary(AgentEvent event, Consumer<String> delta) {
    if (!(event instanceof TextBlockDeltaEvent)
        && !(event instanceof ThinkingBlockDeltaEvent)
        && delta instanceof com.donts.backend.agent.application.task.port.StreamSink stream) {
      stream.boundary();
    }
  }

  private void streamThinking(ExecutionLease lease, Consumer<String> delta, String text) {
    if (delta instanceof com.donts.backend.agent.application.task.port.StreamSink stream) {
      stream.thinking(text);
    } else {
      tasks.thinking(lease, text);
    }
  }

  private boolean trustedValidationDenial(ExecutionLease lease, AllToolsDeniedEvent event) {
    if (event.getDeniedToolCalls().isEmpty()) {
      return false;
    }
    Map<String, String> decisions = candidateTools.systemDecisions(lease);
    return event.getDeniedToolCalls().stream()
        .allMatch(
            call ->
                call.getName().equals(DocumentTool.REQUEST.getCode())
                    && decisions.containsKey(call.getId()));
  }

  private void prepareApproval(
      RequireUserConfirmEvent pending,
      ExecutionLease lease,
      AtomicBoolean approval,
      AtomicBoolean external) {
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (call.getName().equals(McpActionTools.PREPARE)) {
        actionTools.prepare(lease, call);
        approval.set(true);
      } else if (call.getName().equals(CaptureTools.CREATE)) {
        if (captureTools.prepare(lease, call)) {
          external.set(true);
        } else {
          approval.set(true);
        }
      } else if (DocumentTool.REQUEST.getCode().equals(call.getName())) {
        CandidateDecision decision = candidateTools.request(lease, call);
        if (decision.proposal() != null) {
          approval.set(true);
        } else {
          external.set(true);
        }
      } else {
        throw new IllegalStateException("Tool ACL denied");
      }
    }
  }

  private void handleExternalExecution(
      RequireExternalExecutionEvent pending,
      ExecutionLease lease,
      AtomicBoolean approval,
      AtomicBoolean external) {
    boolean waitingUserInput = false;
    boolean hasOtherExternal = false;
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (UserInputTools.ASK_USER.equals(call.getName())) {
        if (userInputTools != null && userInputTools.needsUserResponse(lease, call)) {
          waitingUserInput = true;
        } else {
          hasOtherExternal = true;
        }
      } else {
        hasOtherExternal = true;
      }
    }
    if (waitingUserInput) {
      approval.set(true);
    } else if (hasOtherExternal) {
      external.set(true);
    }
  }
}
