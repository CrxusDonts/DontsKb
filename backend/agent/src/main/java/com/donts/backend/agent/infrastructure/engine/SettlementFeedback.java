package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ModelCallInput;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;
import reactor.core.publisher.Flux;

/** 在下一次模型调用注入服务端由 TaskDelivery 产出的精准补做指示，不持久化为用户消息。 */
public final class SettlementFeedback implements MiddlewareBase {
  @Override
  public int order() {
    return -101;
  }

  /** 每个执行上下文独有的一次性补做反馈信号。 */
  public static final class Signal {
    /** 待注入下一次模型调用的补做说明文本，为空表示无需注入。 */
    private final AtomicReference<String> pending = new AtomicReference<>();

    /** 安排一次默认收口提示。 */
    public void request() {
      pending.set(AgentPrompt.SETTLEMENT_FEEDBACK.text());
    }

    /**
     * 安排一次带有具体交付缺口说明的补做反馈。
     *
     * @param instruction TaskDelivery 产出的精准补做指令，为空时回退默认收口提示
     */
    public void request(String instruction) {
      String text =
          instruction == null || instruction.isBlank()
              ? AgentPrompt.SETTLEMENT_FEEDBACK.text()
              : instruction.strip();
      pending.set(text);
    }

    String consume() {
      return pending.getAndSet(null);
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
    String instruction = signal.consume();
    if (instruction == null) {
      return next.apply(input);
    }
    // 将服务端精准补做指示作为临时 SYSTEM 消息注入下一次推理。
    List<Msg> messages = new ArrayList<>(input.messages());
    Msg feedback = Msg.builder().role(MsgRole.SYSTEM).textContent(instruction).build();
    messages.add(feedback);
    ModelCallInput revised =
        new ModelCallInput(messages, input.tools(), input.options(), input.model());
    return next.apply(revised);
  }
}
