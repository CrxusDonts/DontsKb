package com.donts.backend.capture.application.snapshot.port;

/**
 * 网页正文快照与封面图后台工作线程的入站执行端口。
 */
public interface CaptureSnapshotWorkerPort {
  /**
   * 认领并处理最多一条待处理的快照任务。
   *
   * @return 本轮是否实际处理了任务
   */
  boolean runOne();

  /**
   * 认领并处理最多一条待处理的快照任务，并在成功认领后立即触发可选回调（用于拉起并发槽位）。
   *
   * @param onClaimed 成功认领任务后、执行耗时抓取前的通知回调（可空）
   * @return 本轮是否实际处理了任务
   */
  default boolean runOne(Runnable onClaimed) {
    return runOne();
  }
}
