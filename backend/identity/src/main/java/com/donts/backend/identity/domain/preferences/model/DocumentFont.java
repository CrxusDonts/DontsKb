package com.donts.backend.identity.domain.preferences.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum DocumentFont {
  /**
   * 使用设备上的默认无衬线字体。
   */
  SANS("sans", "无衬线"),
  /**
   * 使用设备已有的衬线字体，不加载外部字体。
   */
  SERIF("serif", "衬线");

  /**
   * 持久化与公开协议使用的稳定编码。
   */
  private final String code;

  /**
   * 字体类型的中文含义。
   */
  private final String desc;

  public static DocumentFont fromCode(String code) {
    for (DocumentFont font : values()) {
      if (font.code.equals(code)) {
        return font;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
