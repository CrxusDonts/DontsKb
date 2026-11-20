package com.donts.backend.capture.domain.model;

import java.time.Instant;

/**
 * 同链接未回收卡片的轻量领域摘要，供详情重复提示使用。
 *
 * @param id                卡片标识
 * @param kind              卡片种类
 * @param rawText           原始正文
 * @param sourceUrl         原始来源链接
 * @param userTitle         用户自定义标题
 * @param organizationState 整理状态
 * @param createdAt         创建时刻
 */
public record DuplicateCaptureSummary(
    String id,
    CaptureKind kind,
    String rawText,
    String sourceUrl,
    String userTitle,
    OrganizationState organizationState,
    Instant createdAt) {}
