package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.skill.UserSkillRepository;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
import com.donts.backend.agent.infrastructure.engine.trace.ToolExecutionTrace;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.ModelCallEndEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ModelCallInput;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.Function;
import reactor.core.publisher.Flux;
import reactor.core.publisher.SynchronousSink;
import reactor.core.scheduler.Scheduler;

/**
 * AgentScope 执行中间件；负责模型请求记忆注入、原生工具 ACL 与预算预留及执行轨迹落库。 对已接入应用层 ToolDispatcher
 * 的工具跳过重复预算扣减与重复记账，保持单一权威计费点。
 */
public class TaskExecutionMiddleware implements MiddlewareBase {
  /** 任务预算查询、预留与结算端口。 */
  private final TaskBudgetStore budgets;

  /** 结构化执行轨迹持久化端口。 */
  private final ExecutionHistoryStore history;

  /** 当前运行可信租约。 */
  private final RunLease lease;

  /** 当前预算周期冻结的执行策略与限额。 */
  private final ExecutionPolicySnapshot policy;

  /** 准入时冻结的能力快照。 */
  private final CapabilitySnapshot snapshot;

  /** 检查执行是否仍获授权并持有有效租约的回调。 */
  private final BooleanSupplier active;

  /** 运行阻塞调用和事件回调的有界调度器。 */
  private final Scheduler blocking;

  /** 每次模型请求实时读取的个人记忆存储。 */
  private final PersonalMemoryStore memories;

  /** 已由应用层 ToolDispatcher 统一管理预算与轨迹的工具名集合，避免重复扣费与重复记账。 */
  private final Set<String> dispatchedToolNames;

  /** 可选防空转守卫，用于保护未经 ToolDispatcher 派发的原生工具。 */
  private final LoopProgressGuard loopGuard;

  /** 技能读取工具派发前的可选按需激活通知（用于在并行执行沙箱命令前完成就绪挂载）。 */
  private Consumer<String> skillActivation;

  /**
   * 构造绑定当前运行输入与能力快照的执行中间件（无防空转守卫的兼容入口）。
   *
   * @param budgets 预算存储端口
   * @param history 执行轨迹存储端口
   * @param lease 当前运行可信租约
   * @param policy 当前冻结执行策略
   * @param snapshot 当前冻结能力快照
   * @param active 活跃状态检查回调
   * @param blocking 阻塞调用调度器
   * @param memories 个人记忆存储
   * @param dispatchedToolNames 由 ToolDispatcher 接管的工具名称集合
   */
  public TaskExecutionMiddleware(
      TaskBudgetStore budgets,
      ExecutionHistoryStore history,
      RunLease lease,
      ExecutionPolicySnapshot policy,
      CapabilitySnapshot snapshot,
      BooleanSupplier active,
      Scheduler blocking,
      PersonalMemoryStore memories,
      Set<String> dispatchedToolNames) {
    this(
        budgets,
        history,
        lease,
        policy,
        snapshot,
        active,
        blocking,
        memories,
        dispatchedToolNames,
        null);
  }

  /**
   * 构造绑定当前运行输入、能力快照与统一防空转守卫的执行中间件。
   *
   * @param budgets 预算存储端口
   * @param history 执行轨迹存储端口
   * @param lease 当前运行可信租约
   * @param policy 当前冻结执行策略
   * @param snapshot 当前冻结能力快照
   * @param active 活跃状态检查回调
   * @param blocking 阻塞调用调度器
   * @param memories 个人记忆存储
   * @param dispatchedToolNames 由 ToolDispatcher 接管的工具名称集合
   * @param loopGuard 统一防空转守卫，可为空
   */
  public TaskExecutionMiddleware(
      TaskBudgetStore budgets,
      ExecutionHistoryStore history,
      RunLease lease,
      ExecutionPolicySnapshot policy,
      CapabilitySnapshot snapshot,
      BooleanSupplier active,
      Scheduler blocking,
      PersonalMemoryStore memories,
      Set<String> dispatchedToolNames,
      LoopProgressGuard loopGuard) {
    this.budgets = budgets;
    this.history = history;
    this.lease = lease;
    this.policy = policy;
    this.snapshot = snapshot;
    this.active = active;
    this.blocking = blocking;
    this.memories = memories;
    this.dispatchedToolNames =
        dispatchedToolNames == null ? Set.of() : Set.copyOf(dispatchedToolNames);
    this.loopGuard = loopGuard;
  }

  /** 注册技能访问激活回调，在 load_skill_through_path 实际执行前通知沙箱准备挂载。 */
  void onSkillAccessed(Consumer<String> handler) {
    skillActivation = handler;
  }

  ExecutionBudgetRemaining budget() {
    return budgets.remaining(lease);
  }

  ModelExecutionOptions modelOptions() {
    return policy.initialOptions();
  }

  @Override
  public int order() {
    return 10000;
  }

  @Override
  public Flux<AgentEvent> onModelCall(
      Agent agent,
      RuntimeContext ctx,
      ModelCallInput input,
      Function<ModelCallInput, Flux<AgentEvent>> next) {
    return Flux.defer(
            () -> {
              if (!active.getAsBoolean()) {
                return Flux.error(new CancellationException());
              }
              if (policy == null) {
                return Flux.error(new IllegalStateException("Missing current execution policy"));
              }
              FrozenPreferenceScope scope =
                  ctx == null ? null : ctx.get(FrozenPreferenceScope.class);
              PersonalMemoryContext memory =
                  new PersonalMemoryContext(
                      memories, lease, scope == null ? null : scope.previousGoal());
              // 1. SelectedTaskModel 内部自行完成按请求模型选择、预留与结算，此处仅注入实时个人记忆。
              if (input.model() instanceof SelectedTaskModel) {
                List<Msg> messages = memory.messages(input.messages());
                ModelCallInput request =
                    messages == input.messages()
                        ? input
                        : new ModelCallInput(
                            messages, input.tools(), input.options(), input.model());
                return next.apply(request).publishOn(blocking, 1);
              }
              // 2. 直连模型路径按策略限额计算超时并预留模型预算，随后在 ModelCallEndEvent 结算真实用量。
              ExecutionBudgetRemaining remaining = budget();
              ModelExecutionOptions selected = modelOptions();
              Duration total = selected.requestDeadline(remaining.activeMillis());
              Duration idle = selected.idleDeadline(remaining.activeMillis());
              ExecutionConfig config =
                  ExecutionConfig.builder().maxAttempts(1).timeout(total).build();
              GenerateOptions.Builder builder =
                  GenerateOptions.builder()
                      .maxTokens(selected.maxOutputTokens())
                      .executionConfig(config);
              if (selected.reasoningEffort() != null) {
                builder.reasoningEffort(selected.reasoningEffort());
              }
              GenerateOptions requestOptions = builder.build();
              GenerateOptions options =
                  GenerateOptions.mergeOptions(requestOptions, input.options());
              String operation = UUID.randomUUID().toString();
              budgets.reserveModel(lease, operation, selected.maxOutputTokens());
              List<Msg> messages = memory.messages(input.messages());
              ModelCallInput request =
                  messages == input.messages() && options == input.options()
                      ? input
                      : new ModelCallInput(messages, input.tools(), options, input.model());
              Flux<AgentEvent> events = next.apply(request).publishOn(blocking, 1);
              if (!(input.model() instanceof OpenAIResponsesChatModel)
                  && !(input.model() instanceof GeminiChatModel)) {
                events =
                    events.doOnNext(
                        event -> {
                          if (event instanceof ModelCallEndEvent end && end.getUsage() != null) {
                            ChatUsage usage = end.getUsage();
                            if (usage.getInputTokens() >= 0
                                && usage.getOutputTokens() >= 0
                                && usage.getCachedTokens() >= 0
                                && usage.getCachedTokens() <= usage.getInputTokens()) {
                              budgets.settleModel(
                                  lease,
                                  operation,
                                  usage.getInputTokens(),
                                  usage.getOutputTokens(),
                                  usage.getCachedTokens());
                            }
                          }
                        });
              }
              return ModelDeadlines.enforce(events, total, idle);
            })
        .subscribeOn(blocking);
  }

  @Override
  public Flux<AgentEvent> onReasoning(
      Agent agent,
      RuntimeContext ctx,
      ReasoningInput input,
      Function<ReasoningInput, Flux<AgentEvent>> next) {
    return Flux.defer(
            () -> {
              ExecutionMessages messages = new ExecutionMessages(history, lease);
              ExecutionMessages.Pending pending =
                  ctx == null ? null : ctx.get(ExecutionMessages.Pending.class);
              return next.apply(input)
                  .publishOn(blocking, 1)
                  .doOnNext(messages::accept)
                  .doOnComplete(() -> messages.complete(pending));
            })
        .subscribeOn(blocking);
  }

  @Override
  public Flux<AgentEvent> onActing(
      Agent agent,
      RuntimeContext ctx,
      ActingInput input,
      Function<ActingInput, Flux<AgentEvent>> next) {
    return Flux.defer(
            () -> {
              // 信任恢复断点中的原审批调用；调度器负责首次派发及其执行轨迹。
              List<ToolUseBlock> tracedCalls = new ArrayList<>();
              for (ToolUseBlock call : input.toolCalls()) {
                if (!active.getAsBoolean()) {
                  return Flux.error(new CancellationException());
                }
                if (!TaskToolCatalog.allows(call.getName())
                    || (snapshot != null && !snapshot.toolNames().contains(call.getName()))) {
                  return Flux.error(new IllegalStateException("Tool ACL denied"));
                }
                if (policy == null) {
                  return Flux.error(new IllegalStateException("Missing current execution policy"));
                }
                boolean dispatched = dispatchedToolNames.contains(call.getName());
                boolean ask = AgentToolNames.WRITES.contains(call.getName());
                if (dispatched && !ask) {
                  continue;
                }
                TrustedAskResumption trusted = ctx.get(TrustedAskResumption.class);
                boolean isRecovery = trusted != null && trusted.consume(call);
                if (!dispatched || isRecovery) {
                  String hash = TrustedAskResumption.hash(call);
                  budgets.reserveTool(lease, call.getName(), call.getId(), hash, ask, isRecovery);
                }
                if (!dispatched) {
                  tracedCalls.add(call);
                }
              }
              // 2. 预通知按需技能挂载，并为原生工具绑定执行轨迹观察者。
              notifyPreDispatchSkillAccess(input.toolCalls());
              if (tracedCalls.isEmpty()) {
                return next.apply(input).publishOn(blocking, 1);
              }
              ToolExecutionTrace trace =
                  new ToolExecutionTrace(history, lease, tracedCalls, loopGuard);
              return next.apply(input)
                  .publishOn(blocking, 1)
                  .doOnNext(trace::accept)
                  .handle(
                      (AgentEvent event, SynchronousSink<AgentEvent> sink) -> {
                        sink.next(event);
                        if (trace.isNoProgressStopped()) {
                          sink.error(
                              new IncompleteModelOutputException(
                                  Reason.RECOVERY_NO_PROGRESS, true));
                        }
                      })
                  .doOnError(trace::failed)
                  .doOnCancel(trace::cancelled);
            })
        .subscribeOn(blocking);
  }

  private void notifyPreDispatchSkillAccess(List<ToolUseBlock> toolCalls) {
    Consumer<String> handler = skillActivation;
    if (handler == null || toolCalls == null || toolCalls.isEmpty()) {
      return;
    }
    for (ToolUseBlock call : toolCalls) {
      if (!AgentTool.LOAD_SKILL.getCode().equals(call.getName()) || call.getInput() == null) {
        continue;
      }
      Object rawSkillId = call.getInput().get("skillId");
      if (!(rawSkillId instanceof String skillId) || skillId.isBlank()) {
        continue;
      }
      UserSkillRepository.skillNameFromId(skillId)
          .ifPresent(
              skillName -> {
                try {
                  handler.accept(skillName);
                } catch (RuntimeException ignored) {
                  /* 预通知激活失败不阻断技能工具本身的调用。 */
                }
              });
    }
  }
}
