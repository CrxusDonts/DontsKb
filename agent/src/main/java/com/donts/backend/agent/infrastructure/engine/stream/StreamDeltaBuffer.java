package com.donts.backend.agent.infrastructure.engine.stream;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.BiConsumer;

/** Orders and batches the fragments received during one model execution. */
public final class StreamDeltaBuffer implements AutoCloseable {
  /** 每批 UTF-8 字节上限。 */
  private static final int MAX_BYTES = 4096;

  /** 提交已接收内容。 */
  private final BiConsumer<String, String> sink;

  /** 可中断的单运行状态锁。 */
  private final ReentrantLock lock = new ReentrantLock();

  /** 独立计时通道。 */
  private final ScheduledExecutorService timer =
      Executors.newSingleThreadScheduledExecutor(
          Thread.ofVirtual().name("agent-stream-timer").factory());

  /** 尚未提交的文本。 */
  private final StringBuilder pending = new StringBuilder();

  /** 上一批提交结果。 */
  private CompletableFuture<Void> submitted = CompletableFuture.completedFuture(null);

  /** 当前批计时任务。 */
  private ScheduledFuture<?> deadline;

  /** 当前批内容类型。 */
  private String kind;

  /** 当前批字节数。 */
  private int bytes;

  /** 等待后续片段的 UTF-16 高代理项。 */
  private char pendingHigh;

  /** 高代理项所属的片段类型。 */
  private String pendingHighKind;

  /** 是否已经关闭。 */
  private boolean closed;

  /**
   * 创建单次运行的流缓冲。
   *
   * @param sink 提交回调
   */
  public StreamDeltaBuffer(BiConsumer<String, String> sink) {
    this.sink = sink;
  }

  /**
   * 顺序接收一个片段。
   *
   * @param nextKind 内容类型
   * @param text 片段文本
   */
  public void append(String nextKind, String text) {
    acquire();
    try {
      if (closed) {
        throw new IllegalStateException("stream closed");
      }
      int offset = completePrevious(nextKind, text);
      if (kind != null && !kind.equals(nextKind)) {
        flushLocked();
      }
      while (offset < text.length()) {
        char current = text.charAt(offset);
        if (Character.isHighSurrogate(current) && offset + 1 == text.length()) {
          pendingHigh = current;
          pendingHighKind = nextKind;
          return;
        }
        if (Character.isSurrogate(current)
            && (!Character.isHighSurrogate(current)
                || !Character.isLowSurrogate(text.charAt(offset + 1)))) {
          throw new IllegalArgumentException("invalid UTF-16 fragment");
        }
        int point = text.codePointAt(offset);
        appendPoint(nextKind, point);
        offset += Character.charCount(point);
      }
    } finally {
      lock.unlock();
    }
  }

  private int completePrevious(String nextKind, String text) {
    if (pendingHigh == 0 || text.isEmpty()) {
      return 0;
    }
    if (!nextKind.equals(pendingHighKind) || !Character.isLowSurrogate(text.charAt(0))) {
      throw new IllegalArgumentException("invalid UTF-16 fragment");
    }
    appendPoint(nextKind, Character.toCodePoint(pendingHigh, text.charAt(0)));
    pendingHigh = 0;
    pendingHighKind = null;
    return 1;
  }

  private void appendPoint(String nextKind, int point) {
    String fragment = new String(Character.toChars(point));
    int size = fragment.getBytes(StandardCharsets.UTF_8).length;
    if (bytes + size > MAX_BYTES) {
      flushLocked();
    }
    if (pending.isEmpty()) {
      kind = nextKind;
      deadline = timer.schedule(this::flush, 100, TimeUnit.MILLISECONDS);
    }
    pending.append(fragment);
    bytes += size;
    if (bytes == MAX_BYTES) {
      flushLocked();
    }
  }

  /** 提交当前批，保持先前批次顺序。 */
  public void flush() {
    acquire();
    try {
      flushLocked();
    } finally {
      lock.unlock();
    }
  }

  private void flushLocked() {
    if (pending.isEmpty()) {
      return;
    }
    awaitSubmitted();
    if (deadline != null) {
      deadline.cancel(false);
    }
    String batchKind = kind;
    String batchText = pending.toString();
    pending.setLength(0);
    bytes = 0;
    kind = null;
    submitted =
        CompletableFuture.runAsync(
            () -> sink.accept(batchKind, batchText),
            runnable -> Thread.ofVirtual().name("agent-stream-submit").start(runnable));
  }

  /** Waits for all earlier fragments to be committed before a control event. */
  public void flushBoundary() {
    acquire();
    try {
      requireCompleteCharacter();
      flushLocked();
      awaitSubmitted();
    } finally {
      lock.unlock();
    }
  }

  /** Discards the unsubmitted tail without claiming to cancel an in-flight transaction. */
  public void discard() {
    timer.shutdownNow();
    boolean interrupted = Thread.interrupted();
    try {
      acquire();
      try {
        closed = true;
        if (deadline != null) {
          deadline.cancel(false);
        }
        pending.setLength(0);
        pendingHigh = 0;
        pendingHighKind = null;
        bytes = 0;
      } finally {
        lock.unlock();
      }
    } finally {
      if (interrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  @Override
  public void close() {
    acquire();
    try {
      if (!closed) {
        requireCompleteCharacter();
        flushLocked();
        awaitSubmitted();
        closed = true;
        timer.shutdownNow();
      }
    } finally {
      lock.unlock();
    }
  }

  private void acquire() {
    try {
      lock.lockInterruptibly();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw new CancellationException("stream interrupted");
    }
  }

  private void awaitSubmitted() {
    try {
      submitted.get();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw new CancellationException("stream interrupted");
    } catch (ExecutionException error) {
      throw new CompletionException(error.getCause());
    }
  }

  private void requireCompleteCharacter() {
    if (pendingHigh != 0) {
      throw new IllegalArgumentException("incomplete UTF-16 fragment");
    }
  }
}
