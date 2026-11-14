package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskExecutionContext;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
import com.donts.backend.agent.infrastructure.engine.trace.ToolExecutionTrace;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ReasoningInput;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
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

  @Override
  public int order() {
    return 10000;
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
                if (!AgentToolCatalog.allows(kind, call.getName())) {
                  return Flux.error(new IllegalStateException("Tool ACL denied"));
                }
                tasks.reserveTool(lease, call.getName());
              }
              ToolExecutionTrace trace = new ToolExecutionTrace(tasks, lease, input.toolCalls());
              return next.apply(input)
                  .publishOn(blocking, 1)
                  .doOnNext(trace::accept)
                  .doOnError(trace::failed);
            })
        .subscribeOn(blocking);
  }
}
