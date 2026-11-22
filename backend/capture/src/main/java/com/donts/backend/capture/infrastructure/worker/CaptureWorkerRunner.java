package com.donts.backend.capture.infrastructure.worker;

import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.SmartLifecycle;

/**
 * 收集卡片后台虚拟线程执行器公共模板，负责并发信号量控制、任务排干与优雅停机。
 */
@Slf4j
public abstract class CaptureWorkerRunner implements SmartLifecycle {
  /**
   * 后台并行处理的最大并发任务槽位数。
   */
  private static final int MAX_CONCURRENT_JOBS = 4;

  /**
   * 兜底轮询周期，保障跨实例或定时重试任务也能及时被处理。
   */
  private static final Duration POLL_INTERVAL = Duration.ofSeconds(10);

  /**
   * 异常后退避等待时长，防止数据库短暂不可用时紧循环。
   */
  private static final Duration ERROR_BACKOFF = Duration.ofSeconds(2);

  /**
   * 主调度线程名称。
   */
  private final String schedulerThreadName;

  /**
   * 工作虚拟线程名称前缀。
   */
  private final String jobThreadPrefix;

  /**
   * 日志上下文描述前缀。
   */
  private final String taskLabel;

  /**
   * 生命周期运行标志。
   */
  private final AtomicBoolean running = new AtomicBoolean(false);

  /**
   * 虚拟线程任务执行器。
   */
  private volatile ExecutorService jobExecutor;

  /**
   * 后台调度虚拟线程实例。
   */
  private volatile Thread workerThread;

  /**
   * 构造收集引擎后台执行器模板。
   *
   * @param schedulerThreadName 主调度线程名称
   * @param jobThreadPrefix 工作虚拟线程名称前缀
   * @param taskLabel 日志描述前缀
   */
  protected CaptureWorkerRunner(
      String schedulerThreadName, String jobThreadPrefix, String taskLabel) {
    this.schedulerThreadName = schedulerThreadName;
    this.jobThreadPrefix = jobThreadPrefix;
    this.taskLabel = taskLabel;
  }

  /**
   * 执行单次任务抢占与处理；返回 {@code true} 表示本次处理了任务并可继续排干。
   *
   * @param spawnHelper 有后续任务可并行时触发派生并发工作线程的回调
   * @return 是否实际处理了一条任务
   */
  protected abstract boolean runOne(Runnable spawnHelper);

  /**
   * 等待下一次同类型任务的提交唤醒信号，直到超时或线程被中断。
   *
   * @param timeout 最大等待时长
   * @throws InterruptedException 等待被停机中断时抛出
   */
  protected abstract void awaitSignal(Duration timeout) throws InterruptedException;

  @Override
  public void start() {
    if (!running.compareAndSet(false, true)) {
      return;
    }
    Semaphore permits = new Semaphore(MAX_CONCURRENT_JOBS);
    ThreadFactory jobThreadFactory = Thread.ofVirtual().name(jobThreadPrefix, 0).factory();
    ExecutorService executor = Executors.newThreadPerTaskExecutor(jobThreadFactory);
    this.jobExecutor = executor;
    workerThread =
        Thread.ofVirtual().name(schedulerThreadName).start(() -> loop(executor, permits));
  }

  @Override
  public void stop() {
    if (!running.compareAndSet(true, false)) {
      return;
    }
    Thread thread = workerThread;
    if (thread != null) {
      thread.interrupt();
    }
    ExecutorService executor = jobExecutor;
    if (executor != null) {
      executor.shutdownNow();
      try {
        executor.awaitTermination(2000L, TimeUnit.MILLISECONDS);
      } catch (InterruptedException _) {
        Thread.currentThread().interrupt();
      }
      jobExecutor = null;
    }
    if (thread != null) {
      try {
        thread.join(2000L);
      } catch (InterruptedException _) {
        Thread.currentThread().interrupt();
      }
      workerThread = null;
    }
  }

  @Override
  public boolean isRunning() {
    return running.get();
  }

  private void loop(ExecutorService executor, Semaphore permits) {
    while (running.get() && !Thread.currentThread().isInterrupted()) {
      try {
        permits.acquire();
        boolean handedOff = false;
        try {
          executor.execute(() -> drainWorkerLoop(executor, permits));
          handedOff = true;
        } finally {
          if (!handedOff) {
            permits.release();
          }
        }
        if (running.get()) {
          awaitSignal(POLL_INTERVAL);
        }
      } catch (InterruptedException _) {
        Thread.currentThread().interrupt();
        break;
      } catch (RejectedExecutionException stopped) {
        if (!running.get()) {
          break;
        }
        log.warn("{}任务调度被拒绝: {}", taskLabel, stopped.getMessage());
      } catch (RuntimeException ex) {
        log.warn("{}后台循环执行失败，稍后继续重试: {}", taskLabel, ex.getMessage(), ex);
        try {
          awaitSignal(ERROR_BACKOFF);
        } catch (InterruptedException _) {
          Thread.currentThread().interrupt();
          break;
        }
      }
    }
  }

  private void drainWorkerLoop(ExecutorService executor, Semaphore permits) {
    boolean[] helperSpawned = new boolean[1];
    try {
      while (running.get() && !Thread.currentThread().isInterrupted()) {
        helperSpawned[0] = false;
        boolean worked =
            runOne(
                () -> {
                  if (!helperSpawned[0] && running.get()) {
                    helperSpawned[0] = true;
                    trySpawnHelper(executor, permits);
                  }
                });
        if (!worked) {
          break;
        }
      }
    } catch (RuntimeException ex) {
      log.warn("{}工作线程执行异常，稍后继续重试: {}", taskLabel, ex.getMessage(), ex);
    } finally {
      permits.release();
    }
  }

  private void trySpawnHelper(ExecutorService executor, Semaphore permits) {
    if (!permits.tryAcquire()) {
      return;
    }
    boolean handedOff = false;
    try {
      executor.execute(() -> drainWorkerLoop(executor, permits));
      handedOff = true;
    } catch (RejectedExecutionException ignored) {
      // 停机过程中执行器已关闭，忽略派生任务。
    } finally {
      if (!handedOff) {
        permits.release();
      }
    }
  }
}
