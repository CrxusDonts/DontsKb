package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class ModelDeadlinesTest {
  @Test
  void totalDeadlineEndsAStreamEvenWhenChunksKeepArriving() {
    var stream = Flux.interval(Duration.ofMillis(10));
    assertThatThrownBy(
            () ->
                ModelDeadlines.enforce(stream, Duration.ofMillis(100), Duration.ofMillis(50))
                    .collectList()
                    .block(Duration.ofSeconds(2)))
        .hasRootCauseInstanceOf(java.util.concurrent.TimeoutException.class);
  }
}
