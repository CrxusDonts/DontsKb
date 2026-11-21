package com.donts.backend.capture.domain.snapshot.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 网页快照抓取与正文提取状态。
 */
@Getter
@RequiredArgsConstructor
public enum SnapshotStatus {
  /**
   * 等待后台抓取正文或封面图。
   */
  PENDING("pending", "待处理"),
  /**
   * 正文或元信息快照已就绪。
   */
  READY("ready", "已就绪"),
  /**
   * 抓取或解析失败。
   */
  FAILED("failed", "已失败");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 状态中文含义。
   */
  private final String desc;

  public static SnapshotStatus fromCode(String code) {
    for (SnapshotStatus value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
