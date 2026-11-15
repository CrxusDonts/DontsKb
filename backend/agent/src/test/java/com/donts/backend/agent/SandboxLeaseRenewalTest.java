package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.Duration;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import org.junit.jupiter.api.Test;

class SandboxLeaseRenewalTest {
  @SuppressWarnings("unchecked")
  @Test
  void periodicCheckRunsWithoutSandboxIoAndStopsOnClose() throws Exception {
    var scheduler = mock(ScheduledExecutorService.class);
    var future = (ScheduledFuture<Object>) mock(ScheduledFuture.class);
    var task = new java.util.concurrent.atomic.AtomicReference<Runnable>();
    when(scheduler.scheduleWithFixedDelay(any(Runnable.class), anyLong(), anyLong(), any()))
        .thenAnswer(
            call -> {
              task.set(call.getArgument(0));
              return future;
            });
    var calls = new java.util.concurrent.atomic.AtomicInteger();
    var type = Class.forName("com.donts.backend.agent.infrastructure.sandbox.SandboxLeaseRenewal");
    var renewal =
        type.getConstructor(
                ScheduledExecutorService.class,
                Runnable.class,
                java.util.function.Consumer.class,
                Duration.class)
            .newInstance(
                scheduler,
                (Runnable) calls::incrementAndGet,
                (java.util.function.Consumer<RuntimeException>) error -> {},
                Duration.ofSeconds(30));
    type.getMethod("start").invoke(renewal);
    task.get().run();
    assertThat(calls).hasValue(1);
    ((AutoCloseable) renewal).close();
    verify(future).cancel(true);
    verify(scheduler).shutdownNow();
  }
}
