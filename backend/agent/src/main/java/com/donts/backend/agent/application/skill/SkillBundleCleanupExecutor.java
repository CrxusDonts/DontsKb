package com.donts.backend.agent.application.skill;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import lombok.extern.slf4j.Slf4j;

/**
 * 基于有界虚拟线程的技能旧 bundle 异步回收执行器；
 * 限制并发度与排队数量并随 Spring 生命周期优雅关闭，单次失败或背压丢弃由既有孤儿资产 GC 兜底。
 */
@Slf4j
final class SkillBundleCleanupExecutor implements AutoCloseable {
  /** 允许同时执行对象存储删除的虚拟线程并发上限。 */
  static final int DEFAULT_MAX_CONCURRENCY = 4;

  /** 允许排队的异步清理任务上限，超出时记录告警并交由孤儿 GC 兜底。 */
  static final int DEFAULT_MAX_PENDING = 256;

  /** 等待并发槽位的超时时间（秒）。 */
  private static final long ACQUIRE_TIMEOUT_SECONDS = 30L;

  /** 优雅停机等待在途清理完成的超时时间（秒）。 */
  private static final long SHUTDOWN_TIMEOUT_SECONDS = 5L;

  /** 按任务创建独立虚拟线程的底层执行器。 */
  private final ExecutorService virtualExecutor =
      Executors.newThreadPerTaskExecutor(
          Thread.ofVirtual().name("dontskb-skill-cleanup-", 0).factory());

  /** 并发执行槽位信号量。 */
  private final Semaphore concurrencySlots;

  /** 允许的最大待执行清理任务数。 */
  private final int maxPending;

  /** 当前已受理但尚未结束的清理任务计数。 */
  private final AtomicInteger pendingCount = new AtomicInteger();

  /** 关闭状态标记，避免停机后继续受理新清理任务。 */
  private final AtomicBoolean closed = new AtomicBoolean();

  SkillBundleCleanupExecutor() {
    this(DEFAULT_MAX_CONCURRENCY, DEFAULT_MAX_PENDING);
  }

  SkillBundleCleanupExecutor(int maxConcurrency, int maxPending) {
    if (maxConcurrency < 1 || maxPending < 1) {
      throw new IllegalArgumentException("Invalid skill cleanup concurrency bounds");
    }
    this.concurrencySlots = new Semaphore(maxConcurrency);
    this.maxPending = maxPending;
  }

  /**
   * 异步调度一次未引用 bundle 资产清理，不阻塞调用方 HTTP 响应。
   *
   * @param ownerId 可信当前账号标识
   * @param assetId 待清理的旧 bundle 资产 ID
   * @param task 实际执行清理的回调
   * @return 成功进入异步调度返回 {@code true}；已关闭或队列饱和时返回 {@code false}
   */
  boolean schedule(String ownerId, String assetId, Runnable task) {
    if (closed.get()) {
      log.debug(
          "Skill bundle async cleanup skipped during shutdown: ownerId={}, assetId={}",
          ownerId,
          assetId);
      return false;
    }
    int currentPending = pendingCount.incrementAndGet();
    if (currentPending > maxPending) {
      pendingCount.decrementAndGet();
      log.warn(
          "Skill bundle async cleanup queue saturated; deferring to orphan GC: ownerId={}, assetId={}, maxPending={}",
          ownerId,
          assetId,
          maxPending);
      return false;
    }
    try {
      virtualExecutor.execute(() -> runBounded(ownerId, assetId, task));
      return true;
    } catch (RejectedExecutionException rejected) {
      pendingCount.decrementAndGet();
      log.debug(
          "Skill bundle async cleanup rejected during shutdown: ownerId={}, assetId={}",
          ownerId,
          assetId);
      return false;
    }
  }

  private void runBounded(String ownerId, String assetId, Runnable task) {
    boolean acquired = false;
    try {
      acquired = concurrencySlots.tryAcquire(ACQUIRE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
      if (!acquired) {
        log.warn(
            "Skill bundle async cleanup timed out waiting for slot: ownerId={}, assetId={}",
            ownerId,
            assetId);
        return;
      }
      task.run();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      log.debug("Skill bundle async cleanup interrupted: ownerId={}, assetId={}", ownerId, assetId);
    } catch (RuntimeException failed) {
      log.warn(
          "Skill bundle async cleanup failed: ownerId={}, assetId={}, cause={}",
          ownerId,
          assetId,
          failed.getClass().getSimpleName());
    } finally {
      if (acquired) {
        concurrencySlots.release();
      }
      pendingCount.decrementAndGet();
    }
  }

  @Override
  public void close() {
    if (!closed.compareAndSet(false, true)) {
      return;
    }
    virtualExecutor.shutdown();
    try {
      if (!virtualExecutor.awaitTermination(SHUTDOWN_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
        virtualExecutor.shutdownNow();
      }
    } catch (InterruptedException interrupted) {
      virtualExecutor.shutdownNow();
      Thread.currentThread().interrupt();
    }
  }
}
