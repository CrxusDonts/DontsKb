package com.donts.backend.capture.infrastructure.worker;

import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.application.snapshot.port.CaptureSnapshotWorkerPort;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 收集卡片网页快照与封面图后台虚拟线程执行器，负责拉起任务处理与唤醒。
 */
@Component
@ConditionalOnProperty(
    name = "backend.capture.workers.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class CaptureSnapshotRunner extends CaptureWorkerRunner {
  /**
   * 快照单步处理端口。
   */
  private final CaptureSnapshotWorkerPort worker;

  /**
   * 跨线程唤醒协调器。
   */
  private final CaptureWorkerSignal signal;

  /**
   * 创建网页快照后台执行器。
   *
   * @param worker 快照单步处理端口
   * @param signal 跨线程唤醒协调器
   */
  public CaptureSnapshotRunner(CaptureSnapshotWorkerPort worker, CaptureWorkerSignal signal) {
    super("capture-snapshot-jobs", "capture-snapshot-job-", "收集卡片网页快照");
    this.worker = worker;
    this.signal = signal;
  }

  @Override
  protected boolean runOne(Runnable spawnHelper) {
    return worker.runOne(spawnHelper);
  }

  @Override
  protected void awaitSignal(Duration timeout) throws InterruptedException {
    signal.awaitSnapshot(timeout);
  }
}
