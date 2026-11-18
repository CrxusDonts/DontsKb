package com.donts.backend.capture.application.preview.port;

/**
 * 网页预览后台轮询线程认领并执行单个抓取任务的入站端口。
 */
public interface CapturePreviewWorkerPort {
  /**
   * 认领并执行一条到期或可重试的网页预览任务。
   *
   * @return 本次实际认领并处理了一条任务时返回 {@code true}
   */
  boolean runOne();
}
