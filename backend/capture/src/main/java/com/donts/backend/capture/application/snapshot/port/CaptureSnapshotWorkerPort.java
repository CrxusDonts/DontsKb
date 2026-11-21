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
}
