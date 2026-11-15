package com.donts.backend.agent.infrastructure.engine;

import io.agentscope.core.event.ModelCallStartEvent;
import java.time.Duration;
import java.util.concurrent.TimeoutException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/** 首个内容事件等待总期限，输出开始后检查空闲；总期限不随事件重置。 */
final class ModelDeadlines {
  private ModelDeadlines() {}

  static <T> Flux<T> enforce(Flux<T> stream, Duration total, Duration idle) {
    Mono<Object> end =
        Mono.delay(total)
            .flatMap(
                ignored ->
                    Mono.error(new TimeoutException("Model request total deadline exceeded")));
    return stream
        .timeout(
            Mono.delay(total),
            event -> Mono.delay(event instanceof ModelCallStartEvent ? total : idle))
        .takeUntilOther(end);
  }
}
