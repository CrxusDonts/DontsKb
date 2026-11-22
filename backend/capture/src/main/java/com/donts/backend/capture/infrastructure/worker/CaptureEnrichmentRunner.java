package com.donts.backend.capture.infrastructure.worker;

import com.donts.backend.capture.application.enrichment.port.CaptureEnrichmentWorkerPort;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 收集卡片异步 AI 理解后台虚拟线程执行器。
 */
@Component
@ConditionalOnProperty(
    name = "backend.capture.workers.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class CaptureEnrichmentRunner extends CaptureWorkerRunner {
  /**
   * AI 理解单步处理端口。
   */
  private final CaptureEnrichmentWorkerPort worker;

  /**
   * 跨线程唤醒协调器。
   */
  private final CaptureWorkerSignal signal;

  /**
   * 创建 AI 理解后台执行器。
   *
   * @param worker AI 理解单步处理端口
   * @param signal 跨线程唤醒协调器
   */
  public CaptureEnrichmentRunner(CaptureEnrichmentWorkerPort worker, CaptureWorkerSignal signal) {
    super("capture-enrichment-jobs", "capture-enrichment-job-", "收集卡片 AI 理解");
    this.worker = worker;
    this.signal = signal;
  }

  @Override
  protected boolean runOne(Runnable spawnHelper) {
    return worker.runOne(spawnHelper);
  }

  @Override
  protected void awaitSignal(Duration timeout) throws InterruptedException {
    signal.awaitEnrichment(timeout);
  }
}
