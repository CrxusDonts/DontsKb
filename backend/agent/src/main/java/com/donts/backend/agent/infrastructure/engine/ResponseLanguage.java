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
import java.util.function.Function;
import reactor.core.publisher.Flux;

/** 每次请求临时重申用户可见交互语言，不持久化或改写模型输出。 */
public final class ResponseLanguage implements MiddlewareBase {
  @Override
  public int order() {
    return -100;
  }

  @Override
  public Flux<AgentEvent> onModelCall(
      Agent agent,
      RuntimeContext context,
      ModelCallInput input,
      Function<ModelCallInput, Flux<AgentEvent>> next) {
    List<Msg> messages = new ArrayList<>(input.messages());
    Msg language =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.RESPONSE_LANGUAGE.text())
            .build();
    messages.add(language);
    ModelCallInput revised =
        new ModelCallInput(messages, input.tools(), input.options(), input.model());
    return next.apply(revised);
  }
}
