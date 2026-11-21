package com.donts.backend.capture.domain.snapshot.model;

import lombok.Getter;

/**
 * 网页抓取与解析阶段的受控领域异常，只携带固定错误枚举。
 */
@Getter
public class SnapshotFailure extends RuntimeException {
  /**
   * 固定失败编码枚举，不包含私有 URL 或响应正文。
   */
  private final SnapshotError reason;

  public SnapshotFailure(SnapshotError reason) {
    super(reason.getCode());
    this.reason = reason;
  }
}
