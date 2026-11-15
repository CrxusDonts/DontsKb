package com.donts.backend.agent.infrastructure.engine.stream;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;
import org.junit.jupiter.api.Test;

class StreamDeltaBufferTest {
  @Test
  void flushPreservesOrderAndTerminalTail() throws Exception {
    List<String> committed = new ArrayList<>();
    BiConsumer<String, String> sink = (kind, text) -> committed.add(kind + ":" + text);
    Class<?> type =
        Class.forName("com.donts.backend.agent.infrastructure.engine.stream.StreamDeltaBuffer");
    Constructor<?> constructor = type.getConstructor(BiConsumer.class);
    Object buffer = constructor.newInstance(sink);
    Method append = type.getMethod("append", String.class, String.class);
    for (int i = 0; i < 10000; i++) {
      append.invoke(buffer, "text", "x");
    }
    append.invoke(buffer, "thinking", "思");
    append.invoke(buffer, "text", "尾");
    type.getMethod("close").invoke(buffer);
    assertThat(committed)
        .allMatch(part -> part.startsWith("text:") || part.startsWith("thinking:"));
    assertThat(String.join("", committed).replace("text:", "").replace("thinking:", ""))
        .isEqualTo("x".repeat(10000) + "思尾");
    assertThat(committed).hasSizeLessThan(10000);
  }

  @Test
  void flushesWithoutFillingAndSplitsOnUtf8Boundaries() throws Exception {
    CountDownLatch first = new CountDownLatch(1);
    List<String> chunks = java.util.Collections.synchronizedList(new ArrayList<>());
    try (StreamDeltaBuffer buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              chunks.add(text);
              first.countDown();
            })) {
      buffer.append("text", "a");
      assertThat(first.await(2, TimeUnit.SECONDS)).isTrue();
      buffer.append("text", "思".repeat(3000));
    }
    assertThat(String.join("", chunks)).isEqualTo("a" + "思".repeat(3000));
    assertThat(chunks).allMatch(chunk -> chunk.getBytes(StandardCharsets.UTF_8).length <= 4096);
  }

  @Test
  void controlBoundaryWaitsForThePersistedBatch() throws Exception {
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    List<String> order = java.util.Collections.synchronizedList(new ArrayList<>());
    StreamDeltaBuffer buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              entered.countDown();
              try {
                release.await();
              } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(error);
              }
              order.add(text);
            });
    buffer.append("text", "before");
    Method boundary = StreamDeltaBuffer.class.getMethod("flushBoundary");
    Thread caller =
        Thread.ofVirtual()
            .start(
                () -> {
                  try {
                    boundary.invoke(buffer);
                    order.add("control");
                  } catch (ReflectiveOperationException error) {
                    throw new IllegalStateException(error);
                  }
                });
    assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
    assertThat(order).isEmpty();
    release.countDown();
    caller.join(2000);
    buffer.close();
    assertThat(order).containsExactly("before", "control");
  }

  @Test
  void discardNeverCommitsTheUnsentTail() throws Exception {
    List<String> committed = java.util.Collections.synchronizedList(new ArrayList<>());
    StreamDeltaBuffer buffer = new StreamDeltaBuffer((kind, text) -> committed.add(text));
    buffer.append("text", "must not appear");
    StreamDeltaBuffer.class.getMethod("discard").invoke(buffer);
    assertThat(committed).isEmpty();
  }

  @Test
  void preservesSurrogatePairsSplitAcrossProviderFragmentsAndBatchBoundaries() {
    List<String> chunks = java.util.Collections.synchronizedList(new ArrayList<>());
    try (StreamDeltaBuffer buffer = new StreamDeltaBuffer((kind, text) -> chunks.add(text))) {
      buffer.append("text", "x".repeat(4095) + "\uD83D");
      buffer.append("text", "\uDE00");
    }
    assertThat(String.join("", chunks)).isEqualTo("x".repeat(4095) + "😀");
    assertThat(chunks)
        .allMatch(
            chunk ->
                new String(chunk.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8)
                    .equals(chunk));
  }

  @Test
  void slowCommitBackpressuresTheNextFullBatchWithoutReordering() throws Exception {
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    CountDownLatch finished = new CountDownLatch(1);
    List<String> committed = java.util.Collections.synchronizedList(new ArrayList<>());
    StreamDeltaBuffer buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              if (committed.isEmpty()) {
                entered.countDown();
                try {
                  release.await();
                } catch (InterruptedException error) {
                  Thread.currentThread().interrupt();
                  throw new IllegalStateException(error);
                }
              }
              committed.add(text);
            });
    buffer.append("text", "a".repeat(4096));
    assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
    Thread producer =
        Thread.ofVirtual()
            .start(
                () -> {
                  buffer.append("text", "b".repeat(4096));
                  finished.countDown();
                });
    assertThat(finished.await(100, TimeUnit.MILLISECONDS)).isFalse();
    release.countDown();
    assertThat(finished.await(2, TimeUnit.SECONDS)).isTrue();
    producer.join();
    buffer.close();
    assertThat(committed).containsExactly("a".repeat(4096), "b".repeat(4096));
  }

  @Test
  void interruptedProducerCanDiscardWhileAnEarlierCommitIsBlocked() throws Exception {
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    CountDownLatch stopped = new CountDownLatch(1);
    CountDownLatch committedFirst = new CountDownLatch(1);
    List<String> committed = java.util.Collections.synchronizedList(new ArrayList<>());
    StreamDeltaBuffer buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              entered.countDown();
              try {
                release.await();
              } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
              }
              committed.add(text);
              committedFirst.countDown();
            });
    buffer.append("text", "a".repeat(4096));
    assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
    Thread producer =
        Thread.ofVirtual()
            .start(
                () -> {
                  try {
                    buffer.append("text", "b".repeat(4096));
                  } catch (RuntimeException expected) {
                    /* interrupted */
                  } finally {
                    stopped.countDown();
                  }
                });
    Thread.sleep(50);
    producer.interrupt();
    boolean stoppedBeforeRelease = stopped.await(1, TimeUnit.SECONDS);
    CountDownLatch discarded = new CountDownLatch(1);
    Thread canceller =
        Thread.ofVirtual()
            .start(
                () -> {
                  buffer.discard();
                  discarded.countDown();
                });
    boolean discardedBeforeRelease = discarded.await(1, TimeUnit.SECONDS);
    release.countDown();
    producer.join(2000);
    canceller.join(2000);
    assertThat(committedFirst.await(2, TimeUnit.SECONDS)).isTrue();
    assertThat(stoppedBeforeRelease).isTrue();
    assertThat(discardedBeforeRelease).isTrue();
    assertThat(committed).containsExactly("a".repeat(4096));
  }

  @Test
  void timerWaitingForSlowCommitDoesNotPreventInterruptedProducerFromStopping() throws Exception {
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    CountDownLatch stopped = new CountDownLatch(1);
    StreamDeltaBuffer buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              entered.countDown();
              try {
                release.await();
              } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
              }
            });
    buffer.append("text", "a".repeat(4096));
    assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
    buffer.append("text", "tail");
    var field = StreamDeltaBuffer.class.getDeclaredField("lock");
    field.setAccessible(true);
    var gate = (java.util.concurrent.locks.ReentrantLock) field.get(buffer);
    long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(2);
    while (!gate.isLocked() && System.nanoTime() < until) Thread.sleep(5);
    assertThat(gate.isLocked()).isTrue();
    Thread producer =
        Thread.ofVirtual()
            .start(
                () -> {
                  try {
                    buffer.append("text", "later");
                  } catch (RuntimeException expected) {
                    /* interrupted */
                  } finally {
                    stopped.countDown();
                  }
                });
    producer.interrupt();
    boolean stoppedBeforeRelease = stopped.await(1, TimeUnit.SECONDS);
    CountDownLatch discarded = new CountDownLatch(1);
    Thread canceller =
        Thread.ofVirtual()
            .start(
                () -> {
                  buffer.discard();
                  discarded.countDown();
                });
    boolean discardedBeforeRelease = discarded.await(1, TimeUnit.SECONDS);
    release.countDown();
    producer.join(2000);
    canceller.join(2000);
    assertThat(stoppedBeforeRelease).isTrue();
    assertThat(discardedBeforeRelease).isTrue();
  }

  @Test
  void interruptedBlockingSubscriberCanDiscardWhileReactorProducerWaitsOnSlowCommit()
      throws Exception {
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    CountDownLatch producerBlocked = new CountDownLatch(1);
    CountDownLatch workerStopped = new CountDownLatch(1);
    var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
    var scheduler = reactor.core.scheduler.Schedulers.fromExecutorService(pool);
    StreamDeltaBuffer buffer =
        new StreamDeltaBuffer(
            (kind, text) -> {
              entered.countDown();
              try {
                release.await();
              } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
              }
            });
    var count = new java.util.concurrent.atomic.AtomicInteger();
    Thread worker =
        Thread.ofVirtual()
            .start(
                () -> {
                  try {
                    reactor.core.publisher.Flux.just("a".repeat(4096), "b".repeat(4096))
                        .publishOn(scheduler, 1)
                        .doOnNext(
                            text -> {
                              if (count.incrementAndGet() == 2) producerBlocked.countDown();
                              buffer.append("text", text);
                            })
                        .blockLast();
                  } catch (RuntimeException expected) {
                    // Cancellation is expected after interrupting the blocking subscriber.
                  } finally {
                    buffer.discard();
                    workerStopped.countDown();
                  }
                });
    assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
    assertThat(producerBlocked.await(2, TimeUnit.SECONDS)).isTrue();
    Thread.sleep(50);
    worker.interrupt();
    boolean stoppedBeforeRelease = workerStopped.await(1, TimeUnit.SECONDS);
    release.countDown();
    worker.join(2000);
    scheduler.dispose();
    pool.shutdownNow();
    assertThat(stoppedBeforeRelease).isTrue();
  }
}
