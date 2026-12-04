package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import io.agentscope.core.event.ModelCallStartEvent;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

class ModelDeadlinesTest {
  @Test
  void frameworkStartDoesNotShortenTheFirstContentDeadline() {
    var started = new ModelCallStartEvent("slow-first-content");
    Flux<Object> stream =
        Flux.<Object>just(started)
            .concatWith(Mono.delay(Duration.ofMillis(200)).map(ignored -> "answer"));
    assertThat(
            ModelDeadlines.enforce(stream, Duration.ofSeconds(2), Duration.ofMillis(50))
                .collectList()
                .block(Duration.ofSeconds(3)))
        .containsExactly(started, "answer");
  }

  @Test
  void stalledOutputStillStopsAtTheIdleDeadline() {
    Flux<String> stream = Flux.just("first content").concatWith(Flux.never());
    assertThatThrownBy(
            () ->
                ModelDeadlines.enforce(stream, Duration.ofSeconds(2), Duration.ofMillis(50))
                    .collectList()
                    .block(Duration.ofSeconds(1)))
        .isInstanceOfSatisfying(
            IncompleteModelOutputException.class,
            error -> assertThat(error.getReason()).isEqualTo(Reason.REQUEST_TIMEOUT));
  }

  @Test
  void totalDeadlineEndsAStreamEvenWhenChunksKeepArriving() {
    var stream = Flux.interval(Duration.ofMillis(10));
    assertThatThrownBy(
            () ->
                ModelDeadlines.enforce(stream, Duration.ofMillis(100), Duration.ofMillis(50))
                    .collectList()
                    .block(Duration.ofSeconds(2)))
        .isInstanceOfSatisfying(
            IncompleteModelOutputException.class,
            error -> assertThat(error.getReason()).isEqualTo(Reason.REQUEST_TIMEOUT));
  }
}
