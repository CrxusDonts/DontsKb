package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.infrastructure.engine.model.MeteredModel;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class ModelBoundaryTest {
  @Test
  void reservesBeforeRealSubscriptionAndRejectsIncompleteFinishReasons() {
    for (String reason : List.of("length", "content_filter", "tool_calls", "missing")) {
      AtomicInteger reservations = new AtomicInteger();
      Model delegate = model(reason.equals("missing") ? null : reason, reservations);
      var checked =
          new MeteredModel(
              delegate, reservations::incrementAndGet, () -> true, Schedulers.immediate());
      assertThatThrownBy(() -> checked.stream(List.of(), List.of(), null).collectList().block())
          .isInstanceOf(RuntimeException.class);
      assertThat(reservations).hasValue(1);
    }
  }

  @Test
  void completeOutputPassesAndCancelledExecutionNeverStartsProvider() {
    AtomicInteger reservations = new AtomicInteger();
    var valid =
        new MeteredModel(
            model("stop", reservations),
            reservations::incrementAndGet,
            () -> true,
            Schedulers.immediate());
    assertThat(valid.stream(List.of(), List.of(), null).collectList().block()).hasSize(1);
    var stopped =
        new MeteredModel(
            model("stop", reservations),
            reservations::incrementAndGet,
            () -> false,
            Schedulers.immediate());
    assertThatThrownBy(() -> stopped.stream(List.of(), List.of(), null).collectList().block())
        .isInstanceOf(RuntimeException.class);
    assertThat(reservations).hasValue(1);
  }

  @Test
  void toolFinishRequiresAnActualToolUseBlock() {
    var reservations = new AtomicInteger();
    var schema = ToolSchema.builder().name("read_document").description("read").build();
    var checked =
        new MeteredModel(
            model("tool_calls", reservations),
            reservations::incrementAndGet,
            () -> true,
            Schedulers.immediate());
    assertThatThrownBy(() -> checked.stream(List.of(), List.of(schema), null).collectList().block())
        .isInstanceOf(RuntimeException.class);
  }

  private Model model(String reason, AtomicInteger reservations) {
    return new Model() {
      public String getModelName() {
        return "deterministic";
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        assertThat(reservations.get()).isGreaterThan(0);
        return Flux.just(
            ChatResponse.builder()
                .content(List.of(TextBlock.builder().text("片段").build()))
                .finishReason(reason)
                .build());
      }
    };
  }
}
