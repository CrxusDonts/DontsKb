package com.donts.backend.agent.infrastructure.execution.embedding;

import com.donts.backend.agent.application.embedding.port.EmbeddingIndexWakeup;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** 个人记忆与历史情景任务的后台异步向量化与回填 Worker。 */
@Component
@ConditionalOnWebApplication
@ConditionalOnProperty(
    name = "backend.agent.worker-enabled",
    havingValue = "true",
    matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class MemoryEmbeddingWorker implements SmartLifecycle, EmbeddingIndexWakeup {
  /** 空闲态轮询间隔（5 秒）。 */
  private static final Duration IDLE_POLL_INTERVAL = Duration.ofSeconds(5);

  /** 连续分批消费时的短暂让出时间，避免长期占用调度资源。 */
  private static final Duration BATCH_YIELD_DELAY = Duration.ofMillis(50);

  /** 已撤销记忆旧向量清理周期（60 秒）。 */
  private static final Duration CLEANUP_INTERVAL = Duration.ofSeconds(60);

  /** 语义检索配置存储（用于发现已启用账号列表）。 */
  private final EmbeddingSettingsStore settingsStore;

  /** 单账号分批向量化执行器。 */
  private final MemoryEmbeddingIndexer indexer;

  /** 配置更新后的合并唤醒信号量。 */
  private final Semaphore wakeupSignal = new Semaphore(0);

  /** 生命周期内私有的单虚拟线程轮询器。 */
  private volatile Thread poller;

  @Override
  public synchronized void start() {
    if (poller != null) {
      return;
    }
    poller = Thread.ofVirtual().name("dontskb-memory-embedding").unstarted(this::pollLoop);
    poller.start();
  }

  @Override
  public synchronized void stop() {
    Thread previous = poller;
    poller = null;
    if (previous != null) {
      previous.interrupt();
    }
  }

  @Override
  public boolean isRunning() {
    return poller != null;
  }

  @Override
  public void requestWakeup() {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              signal();
            }
          });
    } else {
      signal();
    }
  }

  private void signal() {
    synchronized (wakeupSignal) {
      if (wakeupSignal.availablePermits() == 0) {
        wakeupSignal.release();
      }
    }
  }

  private void pollLoop() {
    long nextCleanupNanos = System.nanoTime();
    try {
      while (Thread.currentThread() == poller && !Thread.currentThread().isInterrupted()) {
        int processed = 0;
        try {
          if (System.nanoTime() - nextCleanupNanos >= 0L) {
            nextCleanupNanos = System.nanoTime() + CLEANUP_INTERVAL.toNanos();
            int cleaned = indexer.cleanupRevokedMemoryEmbeddings();
            if (cleaned > 0) {
              log.debug("已清理 {} 条已撤销个人记忆的旧向量索引", cleaned);
            }
          }
          processed = runPass();
        } catch (RuntimeException failure) {
          log.warn("后台记忆向量化轮询暂缓，类别 {}", failure.getClass().getSimpleName());
        }
        if (processed > 0) {
          Thread.sleep(BATCH_YIELD_DELAY);
        } else {
          wakeupSignal.tryAcquire(IDLE_POLL_INTERVAL.toNanos(), TimeUnit.NANOSECONDS);
        }
      }
    } catch (InterruptedException stopped) {
      Thread.currentThread().interrupt();
    }
  }

  /** 对所有已启用语义检索的账号执行一轮分批消费，返回处理总数。 */
  int runPass() {
    List<String> owners = settingsStore.listEnabledOwners();
    int total = 0;
    for (String ownerId : owners) {
      if (Thread.currentThread().isInterrupted()) {
        break;
      }
      total += indexer.processOwner(ownerId);
    }
    return total;
  }
}
