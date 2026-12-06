package com.donts.backend.agent.infrastructure.execution.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.port.MemoryReviewProcessor;
import com.donts.backend.agent.application.memory.port.PreferenceAnalysisException;
import com.donts.backend.agent.infrastructure.persistence.idempotency.AgentIdempotencyMaintenance;
import com.donts.backend.agent.infrastructure.persistence.memory.DuplicatePreferenceCleanup;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewClaim;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/** 独立于聊天任务与定时计划的后台回顾。单实例同时至多分析一条原话，持久限次租约支持重启与多实例。 */
@Component
@ConditionalOnWebApplication
@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)
@EnableConfigurationProperties(MemoryReviewTiming.class)
@RequiredArgsConstructor
@Slf4j
public class MemoryReviewWorker implements SmartLifecycle {
  /** 持久来源与提交边界。 */
  private final MemoryReviewQueue queue;

  /** 不持有数据库事务的分析入口。 */
  private final MemoryReviewProcessor processor;

  /** 清理已生效的同范围、同原文记忆。 */
  private final DuplicatePreferenceCleanup duplicates;

  /** 按分作用域 TTL 清理已过期的幂等操作回执。 */
  private final AgentIdempotencyMaintenance idempotency;

  /** 调度间隔。 */
  private final MemoryReviewTiming timing;

  /** 生命周期内私有的调度线程。 */
  private volatile Thread poller;

  /** 调用取消后，底层线程确实结束才会释放唯一并发槽位。 */
  private volatile Thread analysis;

  @Override
  public synchronized void start() {
    if (poller != null) {
      return;
    }
    poller = Thread.ofVirtual().name("dontskb-memory-review").unstarted(this::poll);
    poller.start();
  }

  private void poll() {
    long nextMaintenance = System.nanoTime();
    try {
      while (Thread.currentThread() == poller && !Thread.currentThread().isInterrupted()) {
        try {
          if (System.nanoTime() - nextMaintenance >= 0) {
            nextMaintenance = System.nanoTime() + timing.maintenanceInterval().toNanos();
            queue.prune();
            queue.backfill();
            duplicates.prune();
            idempotency.pruneExpired();
          }
          if (analysis == null || !analysis.isAlive()) {
            MemoryReviewClaim claim = queue.claim(timing.quietPeriod().toMillis());
            if (claim != null) {
              review(claim);
            }
          }
        } catch (RuntimeException failure) {
          log.warn("记忆回顾轮询暂缓，类别 {}", failure.getClass().getSimpleName());
        }
        Thread.sleep(timing.pollDelay());
      }
    } catch (InterruptedException stopped) {
      Thread.currentThread().interrupt();
    }
  }

  private void review(MemoryReviewClaim claim) throws InterruptedException {
    MemoryReviewSource source = queue.source(claim);
    if (source == null) {
      return;
    }
    FutureTask<Runnable> work = new FutureTask<>(() -> processor.prepare(source));
    if (!startAnalysis(work)) {
      return;
    }
    try {
      Runnable apply = work.get(60, TimeUnit.SECONDS);
      queue.complete(claim, source, apply);
    } catch (ExecutionException | TimeoutException | RuntimeException failure) {
      String reason =
          switch (failure) {
            case TimeoutException timeout -> "timeout";
            case ExecutionException wrapped
                when wrapped.getCause() instanceof PreferenceAnalysisException model ->
                model.reason().getCode();
            default -> "processing_failed";
          };
      log.warn("记忆回顾暂缓，类别 {}", reason);
      queue.defer(claim, reason);
    } finally {
      work.cancel(true);
    }
  }

  private synchronized boolean startAnalysis(FutureTask<Runnable> work) {
    if (Thread.currentThread() != poller || analysis != null && analysis.isAlive()) {
      return false;
    }
    analysis = Thread.ofVirtual().name("dontskb-memory-analysis").start(work);
    return true;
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
}
