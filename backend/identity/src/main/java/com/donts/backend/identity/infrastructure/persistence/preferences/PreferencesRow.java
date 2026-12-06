package com.donts.backend.identity.infrastructure.persistence.preferences;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * 账号偏好 JSONB 载荷的强类型映射；JSON 及领域枚举均不直接泄露数据库对象。
 *
 * @param theme         主题编码
 * @param documentFont  字体编码
 * @param documentWidth 正文宽度编码
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record PreferencesRow(String theme, String documentFont, String documentWidth) {
  boolean isEmpty() {
    return theme == null && documentFont == null && documentWidth == null;
  }
}
