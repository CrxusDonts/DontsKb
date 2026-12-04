package com.donts.backend.agent.infrastructure.execution.task;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.AbstractExecutorService;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.RunnableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

/**
 * 基于每任务虚拟线程的有界阻塞 I/O 执行器：不复用池化虚拟线程，默认允许 32 路并发与 256 个排队项，
 * 避免父任务、并行子任务与嵌套流回调在固定小线程池中互相等待死锁；同时保留取消排队释放容量与真实线程中断语义。
 */
public class BoundedAgentIo extends AbstractExecutorService implements AutoCloseable {
  /** 默认最大并发阻塞 I/O 虚拟线程数。 */
  public static final int DEFAULT_MAX_CONCURRENCY = 32;

  /** 默认最大排队等待任务数。 */
  public static final int DEFAULT_QUEUE_CAPACITY = 256;

  /** 允许同时运行的虚拟线程数上限。 */
  private final int maxConcurrency;

  /** 允许等待调度的队列容量上限。 */
  private final int queueCapacity;

  /** 按任务创建独立虚拟线程的底层执行器，不在线程池内复用虚拟线程。 */
  private final ExecutorService virtualExecutor =
      Executors.newThreadPerTaskExecutor(Thread.ofVirtual().name("dontskb-agent-io-", 0).factory());

  /** 保护并发计数、等待队列与关闭状态的互斥锁。 */
  private final ReentrantLock lock = new ReentrantLock();

  /** 全部活跃虚拟线程结束时唤醒 {@link #awaitTermination(long, TimeUnit)} 的条件队列。 */
  private final Condition terminated = lock.newCondition();

  /** 达到并发上限后的有界 FIFO 等待队列。 */
  private final ArrayDeque<Runnable> queue;

  /** 当前正在执行中的虚拟线程数量。 */
  private int active;

  /** 是否已进入关闭状态（拒绝新提交）。 */
  private boolean shutdown;

  /** 使用默认有界并发（32）与队列容量（256）构造虚拟线程阻塞 I/O 执行器。 */
  public BoundedAgentIo() {
    this(DEFAULT_MAX_CONCURRENCY, DEFAULT_QUEUE_CAPACITY);
  }

  /**
   * 使用显式并发上限与队列容量构造虚拟线程阻塞 I/O 执行器。
   *
   * @param maxConcurrency 最大并发虚拟线程数，必须大于 0
   * @param queueCapacity 最大等待队列容量，不允许为负
   */
  public BoundedAgentIo(int maxConcurrency, int queueCapacity) {
    if (maxConcurrency < 1 || queueCapacity < 0) {
      throw new IllegalArgumentException("Invalid bounded agent IO capacity");
    }
    this.maxConcurrency = maxConcurrency;
    this.queueCapacity = queueCapacity;
    this.queue = new ArrayDeque<>(Math.min(queueCapacity, 64));
  }

  /**
   * 返回当前正在执行的阻塞 I/O 虚拟线程数量。
   *
   * @return 活跃执行计数
   */
  public int getActiveCount() {
    lock.lock();
    try {
      return active;
    } finally {
      lock.unlock();
    }
  }

  @Override
  public void execute(Runnable command) {
    Objects.requireNonNull(command, "command");
    boolean dispatchNow = false;
    lock.lock();
    try {
      if (shutdown) {
        throw new RejectedExecutionException("BoundedAgentIo is shut down");
      }
      if (active < maxConcurrency) {
        active++;
        dispatchNow = true;
      } else if (queue.size() < queueCapacity) {
        queue.addLast(command);
      } else {
        throw new RejectedExecutionException(
            "BoundedAgentIo capacity exceeded: active=" + active + ", queued=" + queue.size());
      }
    } finally {
      lock.unlock();
    }
    if (dispatchNow) {
      startOnVirtualThread(command);
    }
  }

  private void startOnVirtualThread(Runnable task) {
    try {
      virtualExecutor.execute(() -> runAndDrain(task));
    } catch (RuntimeException | Error launchFailure) {
      onSlotReleased();
      throw launchFailure;
    }
  }

  private void runAndDrain(Runnable task) {
    try {
      task.run();
    } finally {
      Runnable next = pollNextOrReleaseSlot();
      if (next != null) {
        try {
          startOnVirtualThread(next);
        } catch (RejectedExecutionException ignored) {
          /* 执行器已进入关闭态，放弃尚未启动的后续排队项。 */
        }
      }
    }
  }

  private Runnable pollNextOrReleaseSlot() {
    lock.lock();
    try {
      while (!queue.isEmpty()) {
        Runnable candidate = queue.pollFirst();
        if (candidate instanceof FutureTask<?> future && future.isCancelled()) {
          continue;
        }
        return candidate;
      }
      releaseActiveLocked();
      return null;
    } finally {
      lock.unlock();
    }
  }

  private void onSlotReleased() {
    lock.lock();
    try {
      releaseActiveLocked();
    } finally {
      lock.unlock();
    }
  }

  private void releaseActiveLocked() {
    if (active > 0) {
      active--;
    }
    if (shutdown && active == 0) {
      terminated.signalAll();
    }
  }

  private void removeQueued(Runnable task) {
    lock.lock();
    try {
      queue.remove(task);
    } finally {
      lock.unlock();
    }
  }

  @Override
  protected <T> RunnableFuture<T> newTaskFor(Callable<T> callable) {
    return new FutureTask<>(callable) {
      @Override
      protected void done() {
        if (isCancelled()) {
          removeQueued(this);
        }
      }
    };
  }

  @Override
  protected <T> RunnableFuture<T> newTaskFor(Runnable runnable, T result) {
    return new FutureTask<>(runnable, result) {
      @Override
      protected void done() {
        if (isCancelled()) {
          removeQueued(this);
        }
      }
    };
  }

  @Override
  public void shutdown() {
    lock.lock();
    try {
      shutdown = true;
      if (active == 0) {
        terminated.signalAll();
      }
    } finally {
      lock.unlock();
    }
    virtualExecutor.shutdown();
  }

  @Override
  public List<Runnable> shutdownNow() {
    List<Runnable> drained;
    lock.lock();
    try {
      shutdown = true;
      drained = new ArrayList<>(queue);
      queue.clear();
      if (active == 0) {
        terminated.signalAll();
      }
    } finally {
      lock.unlock();
    }
    virtualExecutor.shutdownNow();
    return drained;
  }

  @Override
  public boolean isShutdown() {
    lock.lock();
    try {
      return shutdown;
    } finally {
      lock.unlock();
    }
  }

  @Override
  public boolean isTerminated() {
    lock.lock();
    try {
      return shutdown && active == 0 && virtualExecutor.isTerminated();
    } finally {
      lock.unlock();
    }
  }

  @Override
  public boolean awaitTermination(long timeout, TimeUnit unit) throws InterruptedException {
    long nanos = unit.toNanos(timeout);
    long deadline = System.nanoTime() + nanos;
    lock.lock();
    try {
      while (!shutdown || active > 0) {
        long remaining = deadline - System.nanoTime();
        if (remaining <= 0L) {
          return false;
        }
        terminated.awaitNanos(remaining);
      }
    } finally {
      lock.unlock();
    }
    long remaining = Math.max(0L, deadline - System.nanoTime());
    return virtualExecutor.awaitTermination(remaining, TimeUnit.NANOSECONDS);
  }

  @Override
  public void close() {
    shutdownNow();
  }
}
