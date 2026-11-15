package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.content.dto.CandidateDecision;
import com.donts.backend.agent.application.content.dto.CandidateSettlement;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.dto.AgentExecutionOutcome;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskRuntimeContext;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.completion.ResearchCheckException;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxLeaseWatch;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.*;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.Model;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.sandbox.SandboxContext;
import java.time.Duration;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@Component
@RequiredArgsConstructor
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
   * 文章结构读取及不可变修改提案工具。
   */
  private final EditTools editTools;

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
   * 基于正式证据执行无工具完成复核的协作者。
   */
  private final CompletionReviewer completionReviewer;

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

  /** 按请求提交会话模型选择；旧测试构造保留原模型路径。 */
  private com.donts.backend.agent.application.model.TaskModelSelections modelSelections;

  /** 由容器注入请求边界选择事务。 */
  @org.springframework.beans.factory.annotation.Autowired
  public void setModelSelections(
      com.donts.backend.agent.application.model.TaskModelSelections selections) {
    this.modelSelections = selections;
  }

  /** 同进程全部模型请求共享的有界准入。 */
  private com.donts.backend.agent.infrastructure.execution.task.AgentModelGate modelGate;

  @org.springframework.beans.factory.annotation.Autowired
  public void setModelGate(
      com.donts.backend.agent.infrastructure.execution.task.AgentModelGate gate) {
    this.modelGate = gate;
  }

  /** 只读结果请求投影。 */
  private com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection
      resultProjection;

  /** 受理时显式允许的只读结果恢复工具。 */
  private com.donts.backend.agent.infrastructure.engine.context.ResultReadTool resultReadTool;

  @org.springframework.beans.factory.annotation.Autowired
  public void setResultProjection(
      com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection value) {
    this.resultProjection = value;
  }

  @org.springframework.beans.factory.annotation.Autowired
  public void setResultReadTool(
      com.donts.backend.agent.infrastructure.engine.context.ResultReadTool value) {
    this.resultReadTool = value;
  }

  /** 受理时冻结的任务能力。 */
  private final CapabilityStore capabilities;

  /** v2 版本引用的文档工具。 */
  private final CandidateToolsV2 candidateToolsV2;

  /** v2 版本引用的作品工具。 */
  private final ArtifactToolsV2 artifactToolsV2;

  private static boolean writes(ExecutionLease l) {
    return EnumSet.of(TaskKind.AGENT, TaskKind.EDIT, TaskKind.COLLECT, TaskKind.ACTION)
        .contains(l.requireKind());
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
      try {
        return executeLease(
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
      } finally {
        try {
          sandboxExecution.finish(lease, session);
        } catch (Exception stopped) {
          /* 失租、撤销或停止时不提交新检查点，远端仍由外层强制关闭。 */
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
    TaskKind kind = lease.requireKind();
    Model model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            java.util.Objects.requireNonNull(modelSelections),
            modelFactory,
            lease,
            resultProjection,
            snapshot
                .toolNames()
                .contains(
                    com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.NAME));
    if (model
        instanceof com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel selected) {
      selected.setModelGate(modelGate);
    }
    // 1. 按请求选择模型并装饰预算与实时记忆；断点恢复时避免重复注入历史。
    ArrayList<Msg> input = initialInput(lease, session);
    AtomicReference<String> result = new AtomicReference<String>();
    AtomicBoolean approval = new AtomicBoolean();
    AtomicBoolean external = new AtomicBoolean();
    FencedAgentStateStore guarded = executionState(lease, session);
    // 2. 只装配任务类型对应的工具与权限，所有框架状态写入受当前租约隔离。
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
      boolean codeRetried = false;
      boolean reviewRetried = false;
      for (int attempt = 0; attempt < 4; attempt++) {
        int phases = 0;
        do {
          if (++phases > 3) {
            throw new IllegalStateException("Native external resolution did not settle");
          }
          result.set(null);
          external.set(false);
          Map<String, String> systemDecisions =
              kind == TaskKind.AGENT ? candidateTools.systemDecisions(lease) : Map.of();
          List<Msg> resumeInput = input;
          List<Msg> nextInput =
              writes(lease)
                  ? tasks.fenced(
                      lease,
                      () -> approvalResumption.input(lease, guarded, resumeInput, systemDecisions))
                  : input;
          ctx.put(TrustedAskResumption.class, TrustedAskResumption.from(nextInput));
          harness
              .streamEvents(nextInput, ctx)
              .subscribeOn(agentBlockingScheduler)
              .publishOn(agentBlockingScheduler, 1)
              .takeUntilOther(cancellation)
              .doOnNext(
                  guardedEvents(
                      session, event -> consume(event, lease, delta, result, approval, external)))
              .blockLast(phaseDeadline(lease, session));
        } while (external.get());
        if (approval.get()) {
          throw new ApprovalRequiredException();
        }
        if (requiresSettlement(kind, result.get())) {
          tavilyTools.requireSettled(lease);
          if (kind == TaskKind.AGENT) {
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
        }
        if (!codeSettled(lease, session, result.get(), codeRetried)) {
          codeRetried = true;
          Msg correction =
              Msg.builder()
                  .role(MsgRole.USER)
                  .textContent(AgentPrompt.CODE_ARTIFACT_CORRECTION.text())
                  .build();
          input = new ArrayList<>(List.of(correction));
          continue;
        }
        // 4. 非问答任务记录完成复核；有缺口仅允许补交一次，不能因此扩大权限。
        if (requiresReview(kind, result.get())) {
          List<Msg> executionContext = harness.getDelegate().getAgentState(ctx).getContext();
          RubricCheck check =
              completionReviewer.review(model, lease, result.get(), keepRunning, executionContext);
          tasks.rubric(lease, check);
          if (!check.passed()) {
            if (reviewRetried) {
              throw new ResearchCheckException();
            }
            reviewRetried = true;
            tasks.retryAnswer(lease);
            Msg retryMessage =
                Msg.builder()
                    .role(MsgRole.USER)
                    .textContent(
                        AgentPrompt.COMPLETION_CORRECTION.render(
                            Map.of("check", JsonUtils.toJson(check))))
                    .build();
            input = new ArrayList<>(List.of(retryMessage));
            continue;
          }
        }
        return AgentExecutionOutcome.fromSettlement(
            result.get(), new CandidateSettlement(SETTLEMENT_CLEAR, null));
      }
      throw new ResearchCheckException();
    }
  }

  private static boolean needsApprovalRetry(CandidateSettlement settlement, boolean retried) {
    return !retried && "needs_approval".equals(settlement.status());
  }

  private static boolean requiresSettlement(TaskKind kind, String answer) {
    return answer != null && (kind == TaskKind.AGENT || kind == TaskKind.RESEARCH);
  }

  private static boolean requiresReview(TaskKind kind, String answer) {
    return answer != null && kind != TaskKind.ANSWER && kind != TaskKind.AGENT;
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

  private boolean codeSettled(
      ExecutionLease lease, DemandSandbox session, String result, boolean retried) {
    if (session == null || result == null) {
      return true;
    }
    try {
      sandboxExecution.requireSettled(lease);
      return true;
    } catch (SandboxFailure incomplete) {
      if (retried
          || !SandboxFailureCode.CODE_ARTIFACT_INCOMPLETE.getCode().equals(incomplete.getCode())) {
        throw incomplete;
      }
      tasks.retryAnswer(lease);
      return false;
    }
  }

  private FencedAgentStateStore executionState(ExecutionLease lease, DemandSandbox session) {
    Runnable executionGuard =
        session == null ? () -> {} : () -> sandboxExecution.authorize(lease, session);
    return new FencedAgentStateStore(agentStateStore, tasks, lease, executionGuard);
  }

  private ArrayList<Msg> initialInput(ExecutionLease lease, DemandSandbox session) {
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
                .textContent(
                    AgentPrompt.WORKING_SET.render(
                        Map.of("working_set", JsonUtils.toJson(lease.workingSet()))))
                .build();
        input.add(facts);
      }
    }
    if (!lease.previousOutput().isBlank()) {
      Msg previousOutput =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  AgentPrompt.PREVIOUS_OUTPUT.render(
                      Map.of("previous_output", lease.previousOutput())))
              .build();
      input.add(previousOutput);
    }
    if (lease.requireKind() != TaskKind.ANSWER) {
      List<MaterialView> materials = tasks.materialViews(lease);
      if (!materials.isEmpty()) {
        String materialsJson = JsonUtils.toJson(materials);
        Msg context =
            Msg.builder()
                .role(MsgRole.USER)
                .textContent(
                    AgentPrompt.MATERIAL_CONTEXT.render(Map.of("materials", materialsJson)))
                .build();
        input.add(context);
      }
    }
    if (session != null
        && session.getInputs() != null
        && !session.getInputs().equals(ExecutionInputs.empty())) {
      Msg executionInputs =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(
                  AgentPrompt.EXECUTION_INPUTS.render(
                      Map.of("inputs", JsonUtils.toJson(session.getInputs()))))
              .build();
      input.add(executionInputs);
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
      return sandboxExecution.harness(
          model,
          guarded,
          unifiedToolkit(lease, keepRunning, snapshot),
          execution,
          lease,
          session,
          keepRunning,
          snapshot);
    }
    return HarnessFactory.agent(
        model,
        guarded,
        unifiedToolkit(lease, keepRunning, snapshot),
        execution,
        snapshot.toolNames(),
        snapshot.askToolNames());
  }

  private Toolkit unifiedToolkit(
      ExecutionLease lease, BooleanSupplier active, CapabilitySnapshot snapshot) {
    Toolkit toolkit = knowledgeTools.toolkit(lease);
    List<Toolkit> sources =
        List.of(
            candidateToolsV2.toolkit(lease, active),
            artifactToolsV2.toolkit(lease, active, snapshot.artifactKinds()),
            captureTools.toolkit(lease),
            mcpTools.toolkitV2(lease),
            actionTools.toolkitV2(lease),
            tavilyTools.toolkit(lease, active));
    for (Toolkit source : sources) {
      for (String name : source.getToolNames()) {
        toolkit.registerAgentTool(source.getTool(name));
      }
    }
    if (snapshot
        .toolNames()
        .contains(com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.NAME)) {
      if (resultReadTool == null) {
        throw new IllegalStateException("Result reader unavailable");
      }
      Toolkit reader = resultReadTool.toolkit(lease);
      toolkit.registerAgentTool(
          reader.getTool(
              com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.NAME));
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
    } else if (event instanceof RequireUserConfirmEvent pending && writes(lease)) {
      prepareApproval(pending, lease, approval, external);
    } else if (event instanceof RequireExternalExecutionEvent && writes(lease)) {
      external.set(true);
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
    if (lease.requireKind() != TaskKind.AGENT || event.getDeniedToolCalls().isEmpty()) {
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
        actionTools.prepareV2(lease, call);
        approval.set(true);
      } else if (call.getName().equals(CaptureTools.CREATE)) {
        if (captureTools.prepare(lease, call)) {
          external.set(true);
        } else {
          approval.set(true);
        }
      } else if (DocumentTool.REQUEST.getCode().equals(call.getName())) {
        CandidateDecision decision = candidateToolsV2.request(lease, call);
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
}
