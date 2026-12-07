package com.donts.backend.blog.application.share.dto;

import com.donts.backend.blog.domain.model.Heading;
import java.time.Instant;
import java.util.List;

/**
 * 匿名分享页渲染结果（不暴露任何私有 ID 或站点信息）。
 *
 * @param title 文章标题
 * @param html 安全净化后的正文 HTML
 * @param headings 文章目录
 * @param readingMinutes 估算阅读分钟数
 * @param updatedAt 文章最近更新时间
 */
public record RenderedSharedDocument(
    String title, String html, List<Heading> headings, int readingMinutes, Instant updatedAt) {
  public RenderedSharedDocument {
    headings = headings == null ? List.of() : List.copyOf(headings);
  }
}
