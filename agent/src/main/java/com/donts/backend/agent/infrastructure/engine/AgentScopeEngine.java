package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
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
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryModel;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.engine.model.MeteredModel;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.engine.research.PlanFilesystem;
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
   * 禁用隐式重试、代理与重定向的模型HTTP传输。
   */
  private final AgentModelFactory modelFactory;

  /**
   * 显式授权任务的远端沙箱生命周期与作品交付。
   */
  private final SandboxExecution sandboxExecution;

  private static boolean writes(ExecutionLease l) {
    return EnumSet.of(TaskKind.AGENT, TaskKind.EDIT, TaskKind.COLLECT, TaskKind.ACTION)
        .contains(l.requireKind());
  }

  @Override
  public ModelView model(String owner) {
    return modelFactory.binding(owner);
  }

  @Override
  public String execute(ExecutionLease lease, Consumer<String> delta, BooleanSupplier keepRunning) {
    if (lease.requireKind() != TaskKind.AGENT) {
      return executeLease(lease, delta, keepRunning, null);
    }
    try (SandboxLeaseWatch watch = new SandboxLeaseWatch(keepRunning);
        DemandSandbox session = sandboxExecution.demand(lease)) {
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
            session);
      } finally {
        try {
          sandboxExecution.finish(lease, session);
        } catch (Exception stopped) {
          /* 失租、撤销或停止时不提交新检查点，远端仍由外层强制关闭。 */
        }
      }
    }
  }

  private String executeLease(
      ExecutionLease lease,
      Consumer<String> delta,
      BooleanSupplier keepRunning,
      DemandSandbox session) {
    TaskKind kind = lease.requireKind();
    Model metered = executionModel(lease, keepRunning);
    // 1. 固定本次模型并装饰预算与实时记忆；断点恢复时避免重复注入历史。
    ArrayList<Msg> input = initialInput(lease, session);
    AtomicReference<String> result = new AtomicReference<String>();
    AtomicBoolean approval = new AtomicBoolean();
    AtomicBoolean external = new AtomicBoolean();
    FencedAgentStateStore guarded = executionState(lease, session);
    // 2. 只装配任务类型对应的工具与权限，所有框架状态写入受当前租约隔离。
    try (HarnessAgent harness = harness(metered, lease, keepRunning, guarded, session)) {
      RuntimeContext ctx =
          RuntimeContext.builder().userId(lease.ownerId()).sessionId(lease.runId()).build();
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
      for (int attempt = 0; attempt < 2; attempt++) {
        int phases = 0;
        do {
          if (++phases > 3) {
            throw new IllegalStateException("Native external resolution did not settle");
          }
          result.set(null);
          external.set(false);
          Map<String, String> systemDecisions =
              kind == TaskKind.AGENT ? candidateTools.systemDecisions(lease) : Map.of();
          List<Msg> nextInput =
              writes(lease)
                  ? (systemDecisions.isEmpty()
                      ? approvalResumption.input(lease, guarded, input)
                      : approvalResumption.input(lease, guarded, input, systemDecisions))
                  : input;
          harness
              .streamEvents(nextInput, ctx)
              .subscribeOn(agentBlockingScheduler)
              .publishOn(agentBlockingScheduler, 1)
              .takeUntilOther(cancellation)
              .doOnNext(
                  guardedEvents(
                      session, event -> consume(event, lease, delta, result, approval, external)))
              .blockLast(Duration.ofSeconds(session == null ? 300 : 600));
        } while (external.get());
        if (approval.get()) {
          throw new ApprovalRequiredException();
        }
        if (result.get() != null && (kind == TaskKind.AGENT || kind == TaskKind.RESEARCH)) {
          tavilyTools.requireSettled(lease);
          if (kind == TaskKind.AGENT) {
            candidateTools.requireSettled(lease);
            artifactTools.requireSettled(lease);
          }
        }
        if (!codeSettled(lease, session, result.get(), attempt)) {
          Msg correction =
              Msg.builder()
                  .role(MsgRole.USER)
                  .textContent(AgentPrompt.CODE_ARTIFACT_CORRECTION.text())
                  .build();
          input = new ArrayList<>(List.of(correction));
          continue;
        }
        // 4. 非问答任务记录完成复核；有缺口仅允许补交一次，不能因此扩大权限。
        if (kind != TaskKind.ANSWER && kind != TaskKind.AGENT && result.get() != null) {
          List<Msg> executionContext = harness.getDelegate().getAgentState(ctx).getContext();
          RubricCheck check =
              completionReviewer.review(
                  metered, lease, result.get(), keepRunning, executionContext);
          tasks.rubric(lease, check);
          if (!check.passed()) {
            if (attempt == 1) {
              throw new ResearchCheckException();
            }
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
        return result.get();
      }
      throw new ResearchCheckException();
    }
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
      ExecutionLease lease, DemandSandbox session, String result, int attempt) {
    if (session == null || result == null) {
      return true;
    }
    try {
      sandboxExecution.requireSettled(lease);
      return true;
    } catch (SandboxFailure incomplete) {
      if (attempt == 1
          || !SandboxFailureCode.CODE_ARTIFACT_INCOMPLETE.getCode().equals(incomplete.getCode())) {
        throw incomplete;
      }
      tasks.retryAnswer(lease);
      return false;
    }
  }

  private Model executionModel(ExecutionLease lease, BooleanSupplier keepRunning) {
    Model provider = modelFactory.create(lease);
    PersonalMemoryModel memoryModel =
        new PersonalMemoryModel(provider, personalMemory, lease.ownerId());
    return new MeteredModel(
        memoryModel, () -> tasks.reserveModel(lease), keepRunning, agentBlockingScheduler);
  }

  private FencedAgentStateStore executionState(ExecutionLease lease, DemandSandbox session) {
    Runnable executionGuard =
        session == null ? () -> {} : () -> sandboxExecution.authorize(lease, session);
    return new FencedAgentStateStore(agentStateStore, tasks, lease, executionGuard);
  }

  private ArrayList<Msg> initialInput(ExecutionLease lease, DemandSandbox session) {
    ArrayList<Msg> input = new ArrayList<Msg>();
    for (ConversationExchange exchange :
        agentStateStore.exists(lease.ownerId(), FencedAgentStateStore.checkpointId(lease))
            ? List.<ConversationExchange>of()
            : lease.history().exchanges()) {
      Msg question = Msg.builder().role(MsgRole.USER).textContent(exchange.question()).build();
      input.add(question);
      Msg answer = Msg.builder().role(MsgRole.ASSISTANT).textContent(exchange.answer()).build();
      input.add(answer);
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
      String materialsJson = JsonUtils.toJson(tasks.materialViews(lease));
      Msg context =
          Msg.builder()
              .role(MsgRole.USER)
              .textContent(AgentPrompt.MATERIAL_CONTEXT.render(Map.of("materials", materialsJson)))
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
      DemandSandbox session) {
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(tasks, lease, keepRunning, agentBlockingScheduler);
    if (session != null) {
      return sandboxExecution.harness(
          model,
          guarded,
          unifiedToolkit(lease, keepRunning),
          execution,
          lease,
          session,
          keepRunning);
    }
    return switch (lease.requireKind()) {
      case AGENT ->
          HarnessFactory.agent(model, guarded, unifiedToolkit(lease, keepRunning), execution);
      case RESEARCH ->
          HarnessFactory.research(
              model,
              guarded,
              researchToolkit(lease, keepRunning),
              new PlanFilesystem(tasks, lease),
              execution);
      case ACTION -> HarnessFactory.action(model, guarded, actionTools.toolkit(lease), execution);
      case COLLECT ->
          HarnessFactory.collect(model, guarded, captureTools.toolkit(lease), execution);
      case EDIT -> HarnessFactory.edit(model, guarded, editTools.toolkit(lease), execution);
      case ANSWER -> HarnessFactory.create(model, guarded);
    };
  }

  private Toolkit researchToolkit(ExecutionLease lease, BooleanSupplier active) {
    Toolkit toolkit = mcpTools.attach(knowledgeTools.toolkit(lease), lease);
    Toolkit tavily = tavilyTools.toolkit(lease, active);
    for (String name : tavily.getToolNames()) {
      toolkit.registerAgentTool(tavily.getTool(name));
    }
    return toolkit;
  }

  private Toolkit unifiedToolkit(ExecutionLease lease, BooleanSupplier active) {
    Toolkit toolkit = knowledgeTools.toolkit(lease);
    List<Toolkit> sources =
        List.of(
            candidateTools.toolkit(lease, active),
            artifactTools.toolkit(lease, active),
            captureTools.toolkit(lease),
            mcpTools.toolkit(lease),
            actionTools.toolkit(lease),
            tavilyTools.toolkit(lease, active));
    for (Toolkit source : sources) {
      for (String name : source.getToolNames()) {
        toolkit.registerAgentTool(source.getTool(name));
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
    if (event instanceof ModelCallStartEvent) {
      tasks.progress(lease, "model");
    } else if (event instanceof ToolCallStartEvent tool
        && AgentToolCatalog.allows(lease.requireKind(), tool.getToolCallName())) {
      tasks.progress(lease, "preparing:" + tool.getToolCallName());
    } else if (event instanceof ThinkingBlockDeltaEvent thinking) {
      tasks.thinking(lease, thinking.getDelta());
    } else if (event instanceof TextBlockDeltaEvent text) {
      delta.accept(text.getDelta());
    } else if (event instanceof AgentResultEvent answer) {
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
    TaskKind kind = lease.requireKind();
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (kind == TaskKind.AGENT) {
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
          if (candidateTools.request(lease, call).proposal() != null) {
            approval.set(true);
          } else {
            external.set(true);
          }
        } else {
          throw new IllegalStateException("Tool ACL denied");
        }
      } else if (kind == TaskKind.ACTION) {
        actionTools.prepare(lease, call);
        approval.set(true);
      } else if (kind == TaskKind.COLLECT) {
        if (captureTools.prepare(lease, call)) {
          external.set(true);
        } else {
          approval.set(true);
        }
      } else {
        editTools.prepare(lease, call);
        approval.set(true);
      }
    }
  }
}
