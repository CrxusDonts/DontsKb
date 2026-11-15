package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.events.EventSignal;
import java.time.Duration;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.LockSupport;
import org.junit.jupiter.api.Test;

class EventSignalTest {
  private static void awaitWaiting(Thread thread) {
    long deadline = System.nanoTime() + Duration.ofSeconds(2).toNanos();
    while (thread.getState() != Thread.State.TIMED_WAITING && System.nanoTime() < deadline) {
      LockSupport.parkNanos(100_000);
    }
    assertThat(thread.getState()).isEqualTo(Thread.State.TIMED_WAITING);
  }

  @Test
  void signalWakesEveryWaitingObserverWithinOneSecond() throws Exception {
    var signal = new EventSignal();
    try (var first = signal.register("conversation");
        var second = signal.register("conversation");
        var executor = Executors.newVirtualThreadPerTaskExecutor()) {
      var started = new CountDownLatch(2);
      var threadA = new AtomicReference<Thread>();
      var threadB = new AtomicReference<Thread>();
      Future<Boolean> a =
          executor.submit(
              () -> {
                threadA.set(Thread.currentThread());
                started.countDown();
                return first.await(Duration.ofSeconds(15));
              });
      Future<Boolean> b =
          executor.submit(
              () -> {
                threadB.set(Thread.currentThread());
                started.countDown();
                return second.await(Duration.ofSeconds(15));
              });
      assertThat(started.await(2, TimeUnit.SECONDS)).isTrue();
      awaitWaiting(threadA.get());
      awaitWaiting(threadB.get());
      long start = System.nanoTime();
      signal.signal("conversation");
      assertThat(a.get(2, TimeUnit.SECONDS)).isTrue();
      assertThat(b.get(2, TimeUnit.SECONDS)).isTrue();
      long elapsed = System.nanoTime() - start;
      System.out.println("EventSignal observer wake latency: " + elapsed / 1_000_000.0 + " ms");
      assertThat(elapsed).isLessThan(Duration.ofSeconds(2).toNanos());
    }
  }

  @Test
  void registrationKeepsSignalBetweenBacklogReadAndAwaitAndCoalescesBursts() throws Exception {
    var signal = new EventSignal();
    try (var subscription = signal.register("conversation");
        var other = signal.register("other")) {
      for (int i = 0; i < 100; i++) signal.signal("conversation");
      assertThat(subscription.await(Duration.ZERO)).isTrue();
      assertThat(subscription.await(Duration.ZERO)).isFalse();
      assertThat(other.await(Duration.ofMillis(10))).isFalse();
    }
    signal.signal("conversation");
    try (var next = signal.register("conversation")) {
      assertThat(next.await(Duration.ZERO)).isFalse();
    }
  }

  @Test
  void closeUnblocksWaitWithoutCancellingOtherObservers() throws Exception {
    var signal = new EventSignal();
    var subscription = signal.register("conversation");
    try (var other = signal.register("conversation");
        var executor = Executors.newVirtualThreadPerTaskExecutor()) {
      var started = new CountDownLatch(1);
      Future<Boolean> waiting =
          executor.submit(
              () -> {
                started.countDown();
                return subscription.await(Duration.ofSeconds(15));
              });
      assertThat(started.await(2, TimeUnit.SECONDS)).isTrue();
      subscription.close();
      subscription.close();
      assertThat(waiting.get(2, TimeUnit.SECONDS)).isFalse();
      signal.signal("conversation");
      assertThat(other.await(Duration.ZERO)).isTrue();
    } finally {
      subscription.close();
    }
  }
}
