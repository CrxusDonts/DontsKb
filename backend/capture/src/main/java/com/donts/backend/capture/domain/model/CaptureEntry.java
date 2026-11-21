package com.donts.backend.capture.domain.model;

import java.time.Instant;

/**
 * flomo 式时间线轻追记实体。
 *
 * @param id        追记主键
 * @param ownerId   所属账号标识
 * @param captureId 所属收集卡片标识
 * @param body      追记正文（1..10000 码点）
 * @param createdAt 创建时刻
 * @param updatedAt 最近编辑时刻
 */
public record CaptureEntry(
    String id,
    String ownerId,
    String captureId,
    String body,
    Instant createdAt,
    Instant updatedAt) {}
