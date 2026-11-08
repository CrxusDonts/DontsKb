package com.donts.backend.identity.domain.preferences.model;

import java.util.Objects;

/**
 * 账号级通用偏好，不包含本机面板布局或 Agent 配置。
 *
 * @param theme         当前主题策略
 * @param documentFont  阅读与编辑共用的字体类型
 * @param documentWidth 正文宽度
 */
public record Preferences(Theme theme, DocumentFont documentFont, DocumentWidth documentWidth) {
  public Preferences {
    Objects.requireNonNull(theme);
    Objects.requireNonNull(documentFont);
    Objects.requireNonNull(documentWidth);
  }

  public static Preferences defaults() {
    return new Preferences(Theme.SYSTEM, DocumentFont.SANS, DocumentWidth.STANDARD);
  }
}
