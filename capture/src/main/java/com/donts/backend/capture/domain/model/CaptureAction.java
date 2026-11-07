package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集生命周期操作，稳定编码用于持久化及协议，不依赖枚举名称。
 */
@Getter
@RequiredArgsConstructor
public enum CaptureAction {
  /**
   * 移入回收站。
   */
  TRASH("trash", "移入回收站"),
  /**
   * 从回收站恢复。
   */
  RESTORE("restore", "从回收站恢复"),
  /**
   * 归档。
   */
  ARCHIVE("archive", "归档"),
  /**
   * 取消归档。
   */
  UNARCHIVE("unarchive", "取消归档");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 业务状态的中文含义。
   */
  private final String desc;

  public static CaptureAction fromCode(String code) {
    for (CaptureAction value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
