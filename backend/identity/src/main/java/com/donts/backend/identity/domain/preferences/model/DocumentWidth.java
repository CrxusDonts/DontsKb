package com.donts.backend.identity.domain.preferences.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum DocumentWidth {
  /**
   * 适合连续阅读的标准正文宽度。
   */
  STANDARD("standard", "标准"),
  /**
   * 适合表格和图表的宽版正文。
   */
  WIDE("wide", "宽版");

  /**
   * 持久化与公开协议使用的稳定编码。
   */
  private final String code;

  /**
   * 正文宽度的中文含义。
   */
  private final String desc;

  public static DocumentWidth fromCode(String code) {
    for (DocumentWidth width : values()) {
      if (width.code.equals(code)) {
        return width;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
