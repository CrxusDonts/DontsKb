package com.donts.backend.capture.domain.preview.model;

import lombok.Getter;

/**
 * 有限失败原因，不附带URL、地址、HTML或底层请求异常。
 */
@Getter
public final class PreviewFailure extends RuntimeException {
  /**
   * 预览失败时返回的稳定错误码。
   */
  private final PreviewError reason;

  public PreviewFailure(PreviewError reason) {
    super(reason.getCode());
    this.reason = reason;
  }

  public String getCode() {
    return reason.getCode();
  }
}
