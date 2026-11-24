package com.donts.backend.agent.application.execution.port;

import java.time.Instant;

/**
 * 单次后台运行的可信取消信号与截止时刻控制句柄，将 worker 生命周期细节与执行编排解耦。
 */
public interface RunControl {
  /**
   * 判断本次运行是否仍允许继续执行（未收到取消信号、心跳未失效且进程未关闭）。
   *
   * @return 允许继续执行时返回 true
   */
  boolean keepRunning();

  /**
   * 返回本次运行允许的截止时刻，供模型与工具设置匹配代价的超时边界。
   *
   * @return 截止时刻，无显式截止时可返回 null
   */
  default Instant deadline() {
    return null;
  }
}
