package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskExecutionContext;
import com.donts.backend.agent.domain.task.model.TaskKind;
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
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.GenerateOptions;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Scheduler;

@RequiredArgsConstructor
public class TaskExecutionMiddleware implements MiddlewareBase {
  /**
   * 保存任务进度，并管理执行租约和预算。
   */
  private final TaskExecutionContext tasks;

  /**
   * 当前执行的可信身份、目标修订和租约。
   */
  private final ExecutionLease lease;

  /**
   * 检查执行是否仍获授权并持有有效租约的回调。
   */
  private final BooleanSupplier active;

  /**
   * 运行阻塞调用和事件回调的有界调度器。
   */
  private final Scheduler blocking;

  /** 每次模型请求读取当前用户已确认的记忆。 */
  private final PersonalMemoryStore memories;

  /** 当前执行的受理快照是否明确冻结结果读取能力。 */
  private boolean resultReaderAllowed;

  /** 技能读取工具派发前的可选按需激活通知（用于在并行执行沙箱命令前完成就绪挂载）。 */
  private Consumer<String> skillActivation;

  /** 只由可信装配按已验证快照设置。 */
  void allowResultReader(boolean allowed) {
    resultReaderAllowed = allowed;
  }

  /** 注册技能访问激活回调，在 load_skill_through_path 实际执行前通知沙箱准备挂载。 */
  void onSkillAccessed(Consumer<String> handler) {
    skillActivation = handler;
  }

  ExecutionBudgetRemaining budget() {
    return tasks.remaining(lease);
  }

  com.donts.backend.agent.application.model.dto.ModelExecutionOptions modelOptions() {
    return lease.policy().initialOptions();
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
              if (lease.policy() == null) {
                return Flux.error(new IllegalStateException("Missing current execution policy"));
              }
              if (input.model() instanceof SelectedTaskModel) {
                PersonalMemoryContext memory = new PersonalMemoryContext(memories, lease.ownerId());
                List<Msg> messages = memory.messages(input.messages());
                ModelCallInput request =
                    messages == input.messages()
                        ? input
                        : new ModelCallInput(
                            messages, input.tools(), input.options(), input.model());
                return next.apply(request).publishOn(blocking, 1);
              }
              ExecutionBudgetRemaining remaining = budget();
              GenerateOptions options = input.options();
              com.donts.backend.agent.application.model.dto.ModelExecutionOptions selected =
                  modelOptions();
              java.time.Duration total = selected.requestDeadline(remaining.activeMillis());
              java.time.Duration idle = selected.idleDeadline(remaining.activeMillis());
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
              options = GenerateOptions.mergeOptions(requestOptions, input.options());
              String operation = java.util.UUID.randomUUID().toString();
              tasks.reserveModel(lease, operation, selected.maxOutputTokens());
              PersonalMemoryContext memory = new PersonalMemoryContext(memories, lease.ownerId());
              List<Msg> messages = memory.messages(input.messages());
              ModelCallInput request =
                  messages == input.messages() && options == input.options()
                      ? input
                      : new ModelCallInput(messages, input.tools(), options, input.model());
              Flux<AgentEvent> events = next.apply(request).publishOn(blocking, 1);
              if (!(input.model()
                  instanceof
                  io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel)) {
                events =
                    events.doOnNext(
                        event -> {
                          if (event instanceof ModelCallEndEvent end && end.getUsage() != null) {
                            io.agentscope.core.model.ChatUsage usage = end.getUsage();
                            if (usage.getInputTokens() >= 0
                                && usage.getOutputTokens() >= 0
                                && usage.getCachedTokens() >= 0
                                && usage.getCachedTokens() <= usage.getInputTokens()) {
                              tasks.settleModel(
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
              ExecutionMessages messages = new ExecutionMessages(tasks, lease);
              return next.apply(input)
                  .publishOn(blocking, 1)
                  .doOnNext(messages::accept)
                  .doOnComplete(messages::complete);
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
              TaskKind kind = lease.requireKind();
              // 先检查活动身份与工具ACL并逐项预留预算，再让框架实际执行工具。
              for (ToolUseBlock call : input.toolCalls()) {
                if (!active.getAsBoolean()) {
                  return Flux.error(new CancellationException());
                }
                if (!AgentToolCatalog.allows(kind, call.getName())
                    || (AgentTool.READ_EXECUTION_RESULT.getCode().equals(call.getName())
                        && !resultReaderAllowed)) {
                  return Flux.error(new IllegalStateException("Tool ACL denied"));
                }
                if (lease.policy() == null) {
                  return Flux.error(new IllegalStateException("Missing current execution policy"));
                }
                String hash = TrustedAskResumption.hash(call);
                TrustedAskResumption trusted = ctx.get(TrustedAskResumption.class);
                boolean isRecovery = trusted != null && trusted.consume(call);
                tasks.reserveTool(
                    lease,
                    call.getName(),
                    call.getId(),
                    hash,
                    AgentToolCatalog.WRITES.contains(call.getName()),
                    isRecovery);
              }
              notifyPreDispatchSkillAccess(input.toolCalls());
              ToolExecutionTrace trace = new ToolExecutionTrace(tasks, lease, input.toolCalls());
              return next.apply(input)
                  .publishOn(blocking, 1)
                  .doOnNext(trace::accept)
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
