package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.mock;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ModelCallInput;
import io.agentscope.core.model.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class SettlementFeedbackTest {
  @Test
  void feedbackIsLastSystemMessageOnceAndDoesNotMutateTheStoredContext() {
    Msg rules = Msg.builder().role(MsgRole.SYSTEM).textContent("静态规则").build();
    Msg goal = Msg.builder().role(MsgRole.USER).textContent("目标").build();
    Msg answer = Msg.builder().role(MsgRole.ASSISTANT).textContent("过早结束").build();
    List<Msg> stored = List.of(rules, goal, answer);
    ModelCallInput input =
        new ModelCallInput(stored, List.of(), GenerateOptions.builder().build(), mock(Model.class));
    RuntimeContext context = RuntimeContext.builder().userId("owner").sessionId("run").build();
    SettlementFeedback.Signal signal = new SettlementFeedback.Signal();
    context.put(SettlementFeedback.Signal.class, signal);
    SettlementFeedback feedback = new SettlementFeedback();
    AtomicReference<ModelCallInput> actual = new AtomicReference<>();
    signal.request();
    feedback
        .onModelCall(
            null,
            context,
            input,
            revised -> {
              actual.set(revised);
              return Flux.empty();
            })
        .blockLast();
    assertThat(actual.get().messages().subList(0, stored.size())).isEqualTo(stored);
    Msg correction = actual.get().messages().getLast();
    assertThat(correction.getRole()).isEqualTo(MsgRole.SYSTEM);
    assertThat(correction.getTextContent())
        .isEqualTo(
            com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt.SETTLEMENT_FEEDBACK
                .text());
    assertThat(correction.getTextContent().codePointCount(0, correction.getTextContent().length()))
        .isLessThanOrEqualTo(300);
    feedback
        .onModelCall(
            null,
            context,
            input,
            revised -> {
              actual.set(revised);
              return Flux.empty();
            })
        .blockLast();
    assertThat(actual.get()).isSameAs(input);
    assertThat(stored).containsExactly(rules, goal, answer);
  }
}
