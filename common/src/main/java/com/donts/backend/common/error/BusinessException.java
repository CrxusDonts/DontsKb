package com.donts.backend.common.error;

import lombok.Getter;

@Getter
public final class BusinessException extends RuntimeException {
  /**
   * 可公开的业务错误类别，不携带凭据或底层异常文本。
   */
  private final ErrorCode code;

  public BusinessException(ErrorCode code) {
    super(code.getDesc());
    this.code = code;
  }
}
