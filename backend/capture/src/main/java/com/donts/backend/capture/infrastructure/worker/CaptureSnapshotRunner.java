package com.donts.backend.capture.infrastructure.worker;

import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.application.snapshot.port.CaptureSnapshotWorkerPort;
import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * 收集卡片网页快照与封面图后台虚拟线程执行器，负责拉起任务处理与唤醒。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(
    name = "backend.capture.workers.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class CaptureSnapshotRunner implements SmartLifecycle {
  /**
   * 后台并行抓取网页快照的最大并发任务槽位数。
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
   * 快照单步处理端口。
   */
  private final CaptureSnapshotWorkerPort worker;

  /**
   * 跨线程唤醒协调器。
   */
  private final CaptureWorkerSignal signal;

  /**
   * 生命周期运行标志。
   */
  private final AtomicBoolean running = new AtomicBoolean(false);

  /**
   * 有界并发信号量。
   */
  private volatile Semaphore concurrencyPermits = new Semaphore(MAX_CONCURRENT_JOBS);

  /**
   * 虚拟线程任务执行器。
   */
  private volatile ExecutorService jobExecutor;

  /**
   * 后台调度虚拟线程实例。
   */
  private volatile Thread workerThread;

  @Override
  public void start() {
    if (!running.compareAndSet(false, true)) {
      return;
    }
    Semaphore permits = new Semaphore(MAX_CONCURRENT_JOBS);
    ExecutorService executor =
        Executors.newThreadPerTaskExecutor(
            Thread.ofVirtual().name("capture-snapshot-job-", 0).factory());
    this.concurrencyPermits = permits;
    this.jobExecutor = executor;
    workerThread =
        Thread.ofVirtual().name("capture-snapshot-jobs").start(() -> loop(executor, permits));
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
          signal.awaitSnapshot(POLL_INTERVAL);
        }
      } catch (InterruptedException _) {
        Thread.currentThread().interrupt();
        break;
      } catch (RejectedExecutionException stopped) {
        if (!running.get()) {
          break;
        }
        log.warn("收集卡片网页快照任务调度被拒绝: {}", stopped.getMessage());
      } catch (RuntimeException ex) {
        log.warn("收集卡片网页快照后台循环执行失败，稍后继续重试: {}", ex.getMessage(), ex);
        try {
          signal.awaitSnapshot(ERROR_BACKOFF);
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
            worker.runOne(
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
      log.warn("收集卡片网页快照工作线程执行异常，稍后继续重试: {}", ex.getMessage(), ex);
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
