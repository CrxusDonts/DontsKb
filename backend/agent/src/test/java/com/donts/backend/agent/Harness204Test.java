package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class Harness204Test {
  @Test
  void realHarnessHasNoImplicitToolsAndRoundTripsSessionWithoutGlobalJacksonMutation() {
    var calls = new AtomicInteger();
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic-contract";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            assertThat(tools).isEmpty();
            calls.incrementAndGet();
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("实际 Harness 合约回答").build()))
                    .finishReason("stop")
                    .build());
          }
        };
    var store = new InMemoryAgentStateStore();
    var productMapper = com.donts.backend.common.json.JsonUtils.sharedMapper();
    for (int i = 0; i < 2; i++) {
      try (var harness = HarnessFactory.create(model, store)) {
        assertThat(harness.getToolkit().getToolNames()).isEmpty();
        var ctx = RuntimeContext.builder().userId("owner").sessionId("task").build();
        var events =
            harness.streamEvents("问题", ctx).collectList().block(java.time.Duration.ofSeconds(10));
        assertThat(events)
            .anySatisfy(
                event -> {
                  assertThat(event).isInstanceOf(AgentResultEvent.class);
                  assertThat(((AgentResultEvent) event).getResult().getTextContent())
                      .contains("合约回答");
                });
      }
    }
    assertThat(calls).hasValue(2);
    assertThat(store.exists("owner", "task")).isTrue();
    assertThat(com.donts.backend.common.json.JsonUtils.sharedMapper()).isSameAs(productMapper);
  }
}
