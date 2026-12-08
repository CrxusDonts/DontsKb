package com.donts.backend.capture.api.dto;

import java.time.Instant;

/**
 * 收集卡片时间线轻追记公开视图。
 *
 * @param id        追记主键
 * @param body      追记正文
 * @param createdAt 创建时刻（UTC）
 * @param updatedAt 最近修改时刻（UTC）
 */
public record CaptureEntryItem(String id, String body, Instant createdAt, Instant updatedAt) {}
