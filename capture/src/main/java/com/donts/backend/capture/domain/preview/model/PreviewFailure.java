package com.donts.backend.capture.domain.preview.model;

import lombok.Getter;

/**
 * 有限失败原因，不附带URL、地址、HTML或底层请求异常。
 */
@Getter
public final class PreviewFailure extends RuntimeException {
  /**
   * 可检查的稳定失败编码。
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
