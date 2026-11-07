package com.donts.backend.identity.domain.preferences.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum Theme {
  /**
   * 使用当前设备的系统主题。
   */
  SYSTEM("system", "跟随系统"),
  /**
   * 始终使用浅色主题。
   */
  LIGHT("light", "浅色"),
  /**
   * 始终使用深色主题。
   */
  DARK("dark", "深色");

  /**
   * 持久化与公开协议使用的稳定编码。
   */
  private final String code;

  /**
   * 主题的中文含义，不参与存储比较。
   */
  private final String desc;

  public static Theme fromCode(String code) {
    for (Theme theme : values()) {
      if (theme.code.equals(code)) {
        return theme;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
