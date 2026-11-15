package com.donts.backend.capture.domain.workflow.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum CapturePreviewMode {
  /**
   * 将所选原始材料整理为新的知识页面。
   */
  CREATE("create", "创建页面"),
  /**
   * 保留已有原生页面与块身份，在文末追加材料。
   */
  APPEND("append", "追加到页面");

  /**
   * 持久化及协议使用的稳定编码。
   */
  private final String code;

  /**
   * 整理方式的中文含义。
   */
  private final String desc;

  public static CapturePreviewMode fromCode(String code) {
    for (CapturePreviewMode mode : values()) {
      if (mode.code.equals(code)) {
        return mode;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
