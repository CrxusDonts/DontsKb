package com.donts.backend.agent.infrastructure.engine.model;

import io.agentscope.core.message.Msg;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Scheduler;

/**
 * 在实际 provider 订阅前预留预算，并区分正常完成与截断/过滤/缺失终止。
 */
@RequiredArgsConstructor
public class MeteredModel implements Model {
  /**
   * 已装配实时个人记忆的模型，被预算与完整性检查包围。
   */
  private final Model delegate;

  /**
   * 实际订阅模型前预留一次调用预算的动作。
   */
  private final Runnable reserve;

  /**
   * 检查执行是否仍获授权并持有有效租约的回调。
   */
  private final BooleanSupplier active;

  /**
   * 运行阻塞调用和事件回调的有界调度器。
   */
  private final Scheduler blocking;

  @Override
  public String getModelName() {
    return delegate.getModelName();
  }

  @Override
  public int getContextWindowSize() {
    return delegate.getContextWindowSize();
  }

  @Override
  public boolean supportsNativeStructuredOutput() {
    return delegate.supportsNativeStructuredOutput();
  }

  @Override
  public boolean supportsNativeStructuredOutputWithTools() {
    return delegate.supportsNativeStructuredOutputWithTools();
  }

  @Override
  public Flux<ChatResponse> stream(
      List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
    return Flux.defer(
        () -> {
          // 1. 在实际provider订阅前检查活动状态并预留预算，复核请求同样计费。
          if (!active.getAsBoolean()) {
            return Flux.error(new CancellationException());
          }
          reserve.run();
          AtomicBoolean stopped = new AtomicBoolean();
          AtomicBoolean toolUse = new AtomicBoolean();
          // 2. 验证真实终止原因；截断、过滤或没有终止标记都不能作为成功交付。
          return delegate.stream(messages, tools, options)
              .publishOn(blocking, 1)
              .doOnNext(
                  response -> {
                    if (response.getContent().stream()
                        .anyMatch(block -> block instanceof ToolUseBlock)) {
                      toolUse.set(true);
                    }
                    String reason = response.getFinishReason();
                    if (reason != null) {
                      if (!reason.equals("stop")
                          && !(reason.equals("tool_calls")
                              && tools != null
                              && !tools.isEmpty()
                              && toolUse.get())) {
                        throw new IncompleteModelOutputException();
                      }
                      stopped.set(true);
                    }
                  })
              .concatWith(
                  Flux.defer(
                      () ->
                          stopped.get()
                              ? Flux.empty()
                              : Flux.error(new IncompleteModelOutputException())));
        });
  }
}
