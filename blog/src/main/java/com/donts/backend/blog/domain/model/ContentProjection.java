package com.donts.backend.blog.domain.model;

import java.util.List;

/**
 * 只读公开投影与可检查损失。
 *
 * @param html     安全DOM生成的HTML
 * @param text     搜索正文
 * @param headings 页内目录
 * @param warnings 固定告警
 */
public record ContentProjection(
    String html, String text, List<Heading> headings, List<String> warnings) {
  /**
   * 私有内部链接只保留显示文字。
   */
  public static final String PRIVATE_LINK_AS_TEXT = "private_link_as_text";

  /**
   * 资源缺少当前用途所需的匿名授权。
   */
  public static final String RESOURCE_NOT_PUBLIC = "resource_not_public";

  /**
   * HTML作品仅可通过显式下载开放。
   */
  public static final String HTML_DOWNLOAD_ONLY = "html_download_only";

  public ContentProjection {
    headings = List.copyOf(headings);
    warnings = List.copyOf(warnings);
  }
}
