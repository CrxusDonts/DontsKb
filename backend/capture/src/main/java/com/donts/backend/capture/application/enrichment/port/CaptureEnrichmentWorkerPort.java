package com.donts.backend.capture.application.enrichment.port;

/**
 * 收集卡片异步 AI 理解后台工作线程的入站执行端口。
 */
public interface CaptureEnrichmentWorkerPort {
  /**
   * 认领并处理最多一条可执行的 AI 理解任务。
   *
   * @return 本轮是否实际认领并处理了任务
   */
  boolean runOne();

  /**
   * 认领并处理最多一条可执行的 AI 理解任务，并在成功认领后立即触发可选回调（用于拉起并发槽位）。
   *
   * @param onClaimed 成功认领任务后、执行耗时模型调用前的通知回调（可空）
   * @return 本轮是否实际认领并处理了任务
   */
  default boolean runOne(Runnable onClaimed) {
    return runOne();
  }
}
