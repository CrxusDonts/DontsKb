package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import io.agentscope.core.event.ModelCallStartEvent;
import java.time.Duration;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/** 首个内容事件等待总期限，输出开始后检查空闲；总期限不随事件重置。 */
public final class ModelDeadlines {
  private ModelDeadlines() {}

  /** 对单次出站模型调用同时执行总期限与内容空闲期限。 */
  public static <T> Flux<T> enforce(Flux<T> stream, Duration total, Duration idle) {
    Mono<Object> end =
        Mono.delay(total)
            .flatMap(
                ignored -> Mono.error(new IncompleteModelOutputException(Reason.REQUEST_TIMEOUT)));
    return stream
        .timeout(
            Mono.delay(total),
            event -> Mono.delay(event instanceof ModelCallStartEvent ? total : idle),
            Flux.error(() -> new IncompleteModelOutputException(Reason.REQUEST_TIMEOUT)))
        .takeUntilOther(end);
  }
}
