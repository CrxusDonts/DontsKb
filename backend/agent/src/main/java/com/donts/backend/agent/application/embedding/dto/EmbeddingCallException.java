package com.donts.backend.agent.application.embedding.dto;

/** Embedding 上游调用或端点校验失败时抛出的安全分类异常（严禁包含密钥或内网探测详情）。 */
public final class EmbeddingCallException extends RuntimeException {
  /** 安全错误分类码。 */
  private final String errorCode;

  /**
   * 构造带安全错误码的异常。
   *
   * @param errorCode 安全错误分类码（如 {@code auth_failed} / {@code timeout}）
   */
  public EmbeddingCallException(String errorCode) {
    super(errorCode);
    this.errorCode = errorCode;
  }

  /**
   * 构造带安全错误码与底层原因的异常。
   *
   * @param errorCode 安全错误分类码
   * @param cause 底层异常（不向外暴露消息）
   */
  public EmbeddingCallException(String errorCode, Throwable cause) {
    super(errorCode, cause);
    this.errorCode = errorCode;
  }

  /** 返回对外与日志安全的错误分类码。 */
  public String errorCode() {
    return errorCode;
  }
}
