package com.donts.backend.identity.interfaces.http.preferences.dto;

/**
 * 所有输入输出统一采用稳定小写编码。
 *
 * @param theme         主题策略
 * @param documentFont  字体类型
 * @param documentWidth 正文宽度
 */
public record PreferencesResponse(String theme, String documentFont, String documentWidth) {}
