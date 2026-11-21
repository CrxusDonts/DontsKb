package com.donts.backend.capture.domain.snapshot.model;

import lombok.Builder;

/**
 * 从 HTML 提取的网页元信息、主文 Markdown 与可选封面图地址。
 *
 * @param title            网页标题，最多 300 码点
 * @param description      网页简介，最多 2000 码点
 * @param siteName         站点名称，最多 200 码点
 * @param author           作者名称，最多 200 码点
 * @param coverImageUrl    已验证安全格式的封面图 URL，允许为空
 * @param canonicalUrl     规范页面 URL，允许为空
 * @param readableMarkdown 提取并转换的干净主文 Markdown（≤120000 字符）
 */
@Builder
public record ExtractedWebPage(
    String title,
    String description,
    String siteName,
    String author,
    String coverImageUrl,
    String canonicalUrl,
    String readableMarkdown) {}
