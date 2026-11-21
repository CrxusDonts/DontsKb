package com.donts.backend.capture.infrastructure.worker;

import com.donts.backend.capture.application.enrichment.port.CaptureEnrichmentWorkerPort;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * 收集卡片异步 AI 理解后台虚拟线程执行器。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(
    name = "backend.capture.workers.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class CaptureEnrichmentRunner implements SmartLifecycle {
  /**
   * 兜底轮询周期，保障定时重试与快照完成后唤醒不漏单。
   */
  private static final Duration POLL_INTERVAL = Duration.ofSeconds(10);

  /**
   * 异常后退避等待时长。
   */
  private static final Duration ERROR_BACKOFF = Duration.ofSeconds(2);

  /**
   * AI 理解单步处理端口。
   */
  private final CaptureEnrichmentWorkerPort worker;

  /**
   * 跨线程唤醒协调器。
   */
  private final CaptureWorkerSignal signal;

  /**
   * 生命周期运行标志。
   */
  private final AtomicBoolean running = new AtomicBoolean(false);

  /**
   * 后台虚拟线程实例。
   */
  private volatile Thread workerThread;

  @Override
  public void start() {
    if (!running.compareAndSet(false, true)) {
      return;
    }
    workerThread = Thread.ofVirtual().name("capture-enrichment-jobs").start(this::loop);
  }

  @Override
  public void stop() {
    if (!running.compareAndSet(true, false)) {
      return;
    }
    Thread thread = workerThread;
    if (thread != null) {
      thread.interrupt();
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

  private void loop() {
    while (running.get() && !Thread.currentThread().isInterrupted()) {
      try {
        while (running.get() && worker.runOne()) {
          // 连续处理所有可执行理解任务后再进入等待
        }
        if (running.get()) {
          signal.awaitEnrichment(POLL_INTERVAL);
        }
      } catch (InterruptedException _) {
        Thread.currentThread().interrupt();
        break;
      } catch (RuntimeException ex) {
        log.warn("收集卡片 AI 理解后台循环执行失败，稍后继续重试: {}", ex.getMessage(), ex);
        try {
          signal.awaitEnrichment(ERROR_BACKOFF);
        } catch (InterruptedException _) {
          Thread.currentThread().interrupt();
          break;
        }
      }
    }
  }
}
