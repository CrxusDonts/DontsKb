package com.donts.backend.publishing.application.dto;

import com.donts.backend.publishing.domain.model.Heading;
import java.util.List;

/**
 * 当前公开文章及独立安全投影。
 *
 * @param summary 文章摘要
 * @param html 安全正文HTML
 * @param headings 页内目录
 * @param downloads 明确选择的公开下载
 * @param version 公开版本
 */
public record PublicBlogPost(
    PublicBlogPostSummary summary,
    String html,
    List<Heading> headings,
    List<PublicBlogDownload> downloads,
    long version) {}
