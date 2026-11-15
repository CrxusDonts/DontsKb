package com.donts.backend.identity.interfaces.http.preferences.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/**
 * 账号偏好的部分更新，至少提供一项；省略字段保持现值，显式 null 拒绝。
 */
@Getter
@Setter
public class PatchPreferencesRequest {
  /**
   * system、light 或 dark；省略时不调用 setter，显式 null 由 JSON 边界拒绝。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String theme;

  /**
   * sans 或 serif，省略时保留账号已有字体。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String documentFont;

  /**
   * standard 或 wide，省略时保留账号已有宽度。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String documentWidth;
}
