package com.donts.backend.identity.infrastructure.persistence.preferences;

/**
 * 数据库中的偏好稳定编码，JSON 及领域枚举均不直接泄露数据库对象。
 *
 * @param theme         主题编码
 * @param documentFont  字体编码
 * @param documentWidth 正文宽度编码
 */
public record PreferencesRow(String theme, String documentFont, String documentWidth) {}
