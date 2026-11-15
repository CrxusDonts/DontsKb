package com.donts.backend.agent.infrastructure.engine;

import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ModelCallInput;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Function;
import reactor.core.publisher.Flux;

/** 在下一次模型调用注入服务端确定的收口反馈，不持久化为用户消息。 */
public final class SettlementFeedback implements MiddlewareBase {
  /** 每个执行上下文独有的一次性提示标记。 */
  public static final class Signal {
    /** 是否需要在下一次模型请求中反馈。 */
    private final AtomicBoolean pending = new AtomicBoolean();

    /** 安排一次反馈。 */
    public void request() {
      pending.set(true);
    }

    boolean consume() {
      return pending.getAndSet(false);
    }
  }

  @Override
  public Flux<AgentEvent> onModelCall(
      Agent agent,
      RuntimeContext context,
      ModelCallInput input,
      Function<ModelCallInput, Flux<AgentEvent>> next) {
    Signal signal = context.get(Signal.class);
    if (signal == null) {
      return next.apply(input);
    }
    boolean settlement = signal.consume();
    if (!settlement) {
      return next.apply(input);
    }
    List<Msg> messages = new ArrayList<>(input.messages());
    if (settlement) {
      Msg feedback =
          Msg.builder()
              .role(MsgRole.SYSTEM)
              .textContent(
                  "服务端核对：已有候选或作品尚未完成。请逐个检查已准备的候选和作品，根据用户目标请求批准、完成绑定，或对不再需要的对象使用工具明确放弃；不得假定未绑定对象已交付。")
              .build();
      messages.addFirst(feedback);
    }
    ModelCallInput revised =
        new ModelCallInput(messages, input.tools(), input.options(), input.model());
    return next.apply(revised);
  }
}
