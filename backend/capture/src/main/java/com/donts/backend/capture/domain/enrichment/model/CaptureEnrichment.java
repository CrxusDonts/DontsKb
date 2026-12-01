package com.donts.backend.capture.domain.enrichment.model;

import java.time.Instant;
import lombok.Builder;

/**
 * 收集卡片的异步 AI 理解领域状态。
 *
 * @param captureId    卡片标识
 * @param ownerId      可信所属账号标识
 * @param status       理解状态（pending / ready / skipped / failed）
 * @param summary      结构化摘要
 * @param imageCaption 多模态图片说明
 * @param basis        已记录的摘要材料来源，未知时为空
 * @param modelName    执行理解所使用的模型名称
 * @param errorCode    失败时的受控错误编码
 * @param attempts     累计尝试次数
 * @param enrichedAt   理解完成时刻
 * @param updatedAt    最近状态更新时刻
 */
@Builder
public record CaptureEnrichment(
    String captureId,
    String ownerId,
    EnrichmentStatus status,
    String summary,
    String imageCaption,
    String modelName,
    String basis,
    String errorCode,
    int attempts,
    Instant enrichedAt,
    Instant updatedAt) {}
