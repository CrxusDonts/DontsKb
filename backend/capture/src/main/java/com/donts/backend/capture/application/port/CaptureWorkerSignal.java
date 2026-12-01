package com.donts.backend.capture.application.port;

import java.time.Duration;

/**
 * 唤醒收集箱后台异步工作线程的协调端口。
 */
public interface CaptureWorkerSignal {
  /**
   * 立即唤醒网页快照后台工作线程。
   */
  void signalSnapshot();

  /**
   * 立即唤醒 AI 理解后台工作线程。
   */
  void signalEnrichment();

  /** 当前事务提交后唤醒快照线程，无事务时立即唤醒。 */
  void signalSnapshotAfterCommit();

  /** 当前事务提交后唤醒理解线程，无事务时立即唤醒。 */
  void signalEnrichmentAfterCommit();

  /**
   * 等待快照唤醒信号或超时。
   *
   * @param timeout 最长等待时间
   * @throws InterruptedException 线程关闭被中断
   */
  void awaitSnapshot(Duration timeout) throws InterruptedException;

  /**
   * 等待 AI 理解唤醒信号或超时。
   *
   * @param timeout 最长等待时间
   * @throws InterruptedException 线程关闭被中断
   */
  void awaitEnrichment(Duration timeout) throws InterruptedException;
}
