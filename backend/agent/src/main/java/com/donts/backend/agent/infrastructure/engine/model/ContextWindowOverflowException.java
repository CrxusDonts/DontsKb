package com.donts.backend.agent.infrastructure.engine.model;

/**
 * 内部可恢复的上下文超窗异常，由 {@link SelectedTaskModel} 抛出并交由 {@code ContextCompactionMiddleware}
 * 触发一次应急上下文压缩与无缝重试；不得携带凭据或原始上游报文，且不允许透传至应用边界之外。
 */
public final class ContextWindowOverflowException extends RuntimeException {
  /** 固定可观测诊断原因编码（如 precheck_window_exceeded、provider_overflow）。 */
  private final String reason;

  /**
   * 构造上下文超窗内部异常。
   *
   * @param reason 固定脱敏原因标识
   * @param cause 可选底层触发异常
   */
  public ContextWindowOverflowException(String reason, Throwable cause) {
    super(reason, cause);
    this.reason = reason;
  }

  /**
   * 构造无底层原因的上下文超窗异常（用于前置窗口估算拦截）。
   *
   * @param reason 固定脱敏原因标识
   */
  public ContextWindowOverflowException(String reason) {
    this(reason, null);
  }

  /**
   * 返回脱敏原因标识。
   *
   * @return 固定原因编码
   */
  public String getReason() {
    return reason;
  }
}
