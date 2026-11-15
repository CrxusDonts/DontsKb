package com.donts.backend.agent.infrastructure.engine;

import java.time.Duration;
import java.util.concurrent.TimeoutException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/** 对模型事件分别施加空闲和不随事件重置的总期限。 */
final class ModelDeadlines {
  private ModelDeadlines() {}

  static <T> Flux<T> enforce(Flux<T> stream, Duration total, Duration idle) {
    Mono<Object> end =
        Mono.delay(total)
            .flatMap(
                ignored ->
                    Mono.error(new TimeoutException("Model request total deadline exceeded")));
    return stream.timeout(idle).takeUntilOther(end);
  }
}
