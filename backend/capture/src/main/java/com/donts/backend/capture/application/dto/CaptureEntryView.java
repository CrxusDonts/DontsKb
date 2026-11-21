package com.donts.backend.capture.application.dto;

import java.time.Instant;

/**
 * 收集卡片时间线轻追记公开视图。
 *
 * @param id        追记主键
 * @param body      追记正文
 * @param createdAt 创建时刻（ISO 8601 UTC）
 * @param updatedAt 最近修改时刻（ISO 8601 UTC）
 */
public record CaptureEntryView(String id, String body, Instant createdAt, Instant updatedAt) {}
