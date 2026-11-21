package com.donts.backend.capture.domain.snapshot.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 网页快照内容来源。
 */
@Getter
@RequiredArgsConstructor
public enum SnapshotOrigin {
  /**
   * 服务端安全抓取网页生成。
   */
  SERVER("server", "服务端抓取"),
  /**
   * 浏览器扩展直传生成。
   */
  EXTENSION("extension", "扩展直传");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 来源中文含义。
   */
  private final String desc;

  public static SnapshotOrigin fromCode(String code) {
    for (SnapshotOrigin value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
