package com.donts.backend.blog.application.dto;

import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 公开文章摘要。
 *
 * @param id             发布文章标识
 * @param slug           稳定路径
 * @param title          公开标题
 * @param summary        摘要
 * @param tags           公开标签
 * @param pinned         是否置顶
 * @param cover          公开封面路径
 * @param publishedAt    首次发布时间
 * @param updatedAt      当前公开版本时间
 * @param readingMinutes 估计阅读分钟数
 */
@Builder
public record PublicBlogPostSummary(
    String id,
    String slug,
    String title,
    String summary,
    List<BlogTag> tags,
    boolean pinned,
    String cover,
    Instant publishedAt,
    Instant updatedAt,
    int readingMinutes) {}
