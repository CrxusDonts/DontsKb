package com.donts.backend.agent.infrastructure.execution.task;

import java.util.concurrent.TimeoutException;

/**
 * 等待进程内模型并发准入许可超时的明确异常类型，便于与模型请求或子任务总超时区分诊断。
 */
public final class ModelGateTimeoutException extends RuntimeException {
  /**
   * 构造包装底层超时原因的并发准入超时异常。
   *
   * @param cause 底层等待超时异常
   */
  public ModelGateTimeoutException(TimeoutException cause) {
    super("Timed out waiting for shared model gate permit", cause);
  }
}
