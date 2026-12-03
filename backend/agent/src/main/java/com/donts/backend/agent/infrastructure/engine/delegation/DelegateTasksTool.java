package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.model.ChatResponse;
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
import io.agentscope.core.tool.subagent.SubAgentConfig;
import io.agentscope.core.tool.subagent.SubAgentProvider;
import io.agentscope.core.tool.subagent.SubAgentTool;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import reactor.util.context.Context;

/** 以同一父运行内的原生 AgentScope 子 Agent 执行有限并行分工。 */
@Component
@RequiredArgsConstructor
public class DelegateTasksTool {
  /** 父模型看到的任务数组。 */
  private static final String ASSIGNMENTS = "assignments";

  /** 每项的独立目标。 */
  private static final String GOAL = "goal";

  /** 用户和父模型明确传递的背景数据。 */
  private static final String CONTEXT = "context";

  /** 可安全公开的子任务失败状态。 */
  private static final String FAILED = "failed";

  /** 每父任务最多三个独立子项。 */
  private static final int LIMIT = 3;

  /** 仅交叉开放父任务当前冻结的本人知识库读取。 */
  private static final Set<String> READ_TOOLS = Set.of(KnowledgeTools.SEARCH, KnowledgeTools.READ);

  /** 父预算和运行截止之前保留子任务的独立上限。 */
  private static final Duration CHILD_TIMEOUT = Duration.ofSeconds(90);

  /** 子任务目标和可选上下文的字符上限。 */
  private static final int MAX_GOAL = 2000;

  /** 传给子任务的可选上下文上限。 */
  private static final int MAX_CONTEXT = 12000;

  /** 回传和持久化的摘要长度上限。 */
  private static final int MAX_SUMMARY = 4000;

  /** 子任务独立循环的工具迭代上限。 */
  private static final int CHILD_ITERATIONS = 5;

  /** 子项原子准入和持久终态。 */
  private final DelegatedTaskStore tasks;

  /** 父任务实际可用的本人知识受控工具。 */
  private final KnowledgeTools knowledge;

  /** 父任务的工具调用总预算。 */
  private final TaskBudgetStore budgets;

  /** 确保子任务请求仍属于当前父运行。 */
  private final TaskFence fence;

  /** 隔离 PostgreSQL 与产品工具的阻塞工作。 */
  private final Scheduler agentBlockingScheduler;

  public AgentTool tool(
      RunLease lease, CapabilitySnapshot snapshot, RunControl control, Model model) {
    Invocation invocation = new Invocation(lease, snapshot, control, model);
    Map<String, Object> item =
        ToolSchemas.object(
            Map.of(
                GOAL,
                ToolSchemas.described(ToolSchemas.stringRange(1, MAX_GOAL), "独立目标和期望回传的依据或草稿"),
                CONTEXT,
                ToolSchemas.described(ToolSchemas.stringMax(MAX_CONTEXT), "为完成该目标所需的背景材料")),
            List.of(GOAL));
    Map<String, Object> schema =
        ToolSchemas.object(
            Map.of(ASSIGNMENTS, ToolSchemas.arrayRange(item, 1, LIMIT)), List.of(ASSIGNMENTS));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.DELEGATE_TASKS)
            .description("并行委派互不依赖的分析或草拟工作。子 Agent 只能读取本人知识库，无外网、执行、写入、连接或再委派权限。核对每项状态与依据，缺口由你处理。")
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
      return Mono.just(result(callId, batch.tasks()));
    }
    List<DelegatedTaskView> admitted = batch.tasks();
    return Flux.range(0, admitted.size())
        .flatMapSequential(
            index -> {
              DelegatedTaskView item = admitted.get(index);
              return "running".equals(item.status())
                  ? run(invocation, item, input.get(index))
                  : Mono.just(item);
            },
            LIMIT)
        .collectList()
        .map(done -> result(callId, done));
  }

  private Mono<DelegatedTaskView> run(
      Invocation invocation, DelegatedTaskView item, DelegatedAssignment assignment) {
    return Mono.defer(
            () -> {
              ensureActive(invocation);
              List<ReActAgent> agents = new ArrayList<>(2);
              return Mono.using(
                  () -> agents,
                  opened -> invokeNative(invocation, item, assignment, opened),
                  opened -> opened.forEach(ReActAgent::close));
            })
        .timeout(timeout(invocation.control()))
        .publishOn(agentBlockingScheduler)
        .map(DelegateTasksTool::terminal)
        .onErrorResume(
            error -> {
              ensureActive(invocation);
              return Mono.just(new Terminal(FAILED, "子任务执行失败或超过时间限制。"));
            })
        .map(
            outcome -> {
              ensureActive(invocation);
              return tasks.finish(
                  invocation.lease(), item.id(), outcome.status(), outcome.summary());
            })
        .subscribeOn(agentBlockingScheduler);
  }

  private Mono<ToolResultBlock> invokeNative(
      Invocation invocation,
      DelegatedTaskView item,
      DelegatedAssignment assignment,
      List<ReActAgent> agents) {
    SubAgentProvider<ReActAgent> provider =
        () -> {
          ReActAgent agent = createChild(invocation, item.id());
          agents.add(agent);
          return agent;
        };
    SubAgentConfig config = SubAgentConfig.builder().forwardEvents(false).build();
    SubAgentTool tool = new SubAgentTool(provider, config);
    RuntimeContext context = RuntimeContext.builder().userId(invocation.lease().ownerId()).build();
    String message = JsonUtils.toJson(assignment);
    ToolCallParam child =
        ToolCallParam.builder().input(Map.of("message", message)).runtimeContext(context).build();
    return tool.callAsync(child).contextWrite(ignored -> Context.empty());
  }

  private ReActAgent createChild(Invocation invocation, String childId) {
    Toolkit toolkit = new Toolkit();
    Toolkit authorized = knowledge.toolkit(invocation.lease());
    PermissionContextState.Builder permissions =
        PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String name : READ_TOOLS) {
      if (invocation.snapshot().toolNames().contains(name) && authorized.getTool(name) != null) {
        toolkit.registerTool(meteredRead(invocation, childId, authorized.getTool(name)));
        PermissionRule rule =
            new PermissionRule(name, null, PermissionBehavior.ALLOW, "delegation");
        permissions.addAllowRule(name, rule);
      }
    }
    PermissionContextState permissionContext = permissions.build();
    return ReActAgent.builder()
        .name("DontsKbDelegate")
        .model(childModel(invocation))
        .sysPrompt(AgentPrompt.DELEGATED_TASK.text())
        .toolkit(toolkit)
        .permissionContext(permissionContext)
        .maxIters(CHILD_ITERATIONS)
        .stateStore(new InMemoryAgentStateStore())
        .build();
  }

  private Model childModel(Invocation invocation) {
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
                  return invocation.model().stream(messages, tools, options);
                })
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private AgentTool meteredRead(Invocation invocation, String childId, AgentTool source) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(source.getName())
            .description(source.getDescription())
            .readOnly(true)
            .inputSchema(source.getParameters());
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.fromRunnable(
                () -> {
                  ensureActive(invocation);
                  RunLease lease = invocation.lease();
                  String childCall = childId + ":" + param.getToolUseBlock().getId();
                  String hash = ContentDigests.sha256(JsonUtils.toCanonicalJson(param.getInput()));
                  budgets.reserveTool(lease, source.getName(), childCall, hash, false, false);
                })
            .subscribeOn(agentBlockingScheduler)
            .then(Mono.defer(() -> source.callAsync(param)));
      }
    };
  }

  private void ensureActive(Invocation invocation) {
    RunControl control = invocation.control();
    if (!control.keepRunning() || expired(control)) {
      throw new CancellationException();
    }
    fence.assertActive(invocation.lease());
  }

  private static boolean expired(RunControl control) {
    Instant deadline = control.deadline();
    return deadline != null && !deadline.isAfter(Instant.now());
  }

  private static Duration timeout(RunControl control) {
    Instant deadline = control.deadline();
    if (deadline == null) {
      return CHILD_TIMEOUT;
    }
    Duration remaining = Duration.between(Instant.now(), deadline);
    if (remaining.isZero() || remaining.isNegative()) {
      return Duration.ofMillis(1);
    }
    return remaining.compareTo(CHILD_TIMEOUT) < 0 ? remaining : CHILD_TIMEOUT;
  }

  private static Terminal terminal(ToolResultBlock block) {
    if (block.getState() == ToolResultState.ERROR) {
      return new Terminal(FAILED, "子任务未能生成结果。");
    }
    String text =
        block.getOutput().stream()
            .filter(TextBlock.class::isInstance)
            .map(TextBlock.class::cast)
            .map(TextBlock::getText)
            .findFirst()
            .orElse("");
    String[] result = text.split("\\n\\n", 2);
    if (result.length < 2 || result[1].isBlank() || "(No response)".equals(result[1])) {
      return new Terminal(FAILED, "子任务未能生成结果。");
    }
    String summary = result[1].strip();
    int length = summary.codePointCount(0, summary.length());
    return new Terminal(
        "succeeded",
        length <= MAX_SUMMARY
            ? summary
            : summary.substring(0, summary.offsetByCodePoints(0, MAX_SUMMARY)));
  }

  private static ToolResultBlock result(String id, List<DelegatedTaskView> tasks) {
    return ToolResultBlock.text(JsonUtils.toJson(tasks))
        .withIdAndName(id, AgentToolNames.DELEGATE_TASKS);
  }

  private static List<DelegatedAssignment> decode(Map<String, Object> input) {
    if (!input.keySet().equals(Set.of(ASSIGNMENTS))
        || !(input.get(ASSIGNMENTS) instanceof List<?> items)
        || items.isEmpty()
        || items.size() > LIMIT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return items.stream().map(DelegateTasksTool::assignment).toList();
  }

  private static DelegatedAssignment assignment(Object item) {
    if (!(item instanceof Map<?, ?> map)
        || !Set.of(GOAL, CONTEXT).containsAll(map.keySet())
        || !(map.get(GOAL) instanceof String goal)
        || goal.isBlank()
        || goal.codePointCount(0, goal.length()) > MAX_GOAL) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object raw = map.get(CONTEXT);
    if (raw != null
        && (!(raw instanceof String context)
            || context.codePointCount(0, context.length()) > MAX_CONTEXT)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new DelegatedAssignment(goal.strip(), raw == null ? null : ((String) raw).strip());
  }

  /**
   * @param lease 父运行租约
   * @param snapshot 父任务工具权限
   * @param control 父取消/截止控制
   * @param model 由父预算控制的模型
   */
  private record Invocation(
      RunLease lease, CapabilitySnapshot snapshot, RunControl control, Model model) {}

  /**
   * @param status 持久化终态
   * @param summary 向父 Agent 提供的有界结果
   */
  private record Terminal(String status, String summary) {}
}
