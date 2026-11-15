package com.donts.backend.blog.domain.model;

import java.util.List;

/**
 * 供公开访问的内容及转换损失。
 *
 * @param html     安全DOM生成的HTML
 * @param text     搜索正文
 * @param headings 页内目录
 * @param warnings 固定告警
 */
public record ContentProjection(
    String html, String text, List<Heading> headings, List<String> warnings) {
  public ContentProjection {
    headings = List.copyOf(headings);
    warnings = List.copyOf(warnings);
  }
}
