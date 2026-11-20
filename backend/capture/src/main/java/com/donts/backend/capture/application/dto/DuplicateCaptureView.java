package com.donts.backend.capture.application.dto;

import java.time.Instant;

/**
 * 同来源链接的其他未回收收集卡片摘要。
 *
 * @param id                卡片标识
 * @param displayTitle      展示标题
 * @param organizationState 整理状态编码
 * @param createdAt         创建时刻
 */
public record DuplicateCaptureView(
    String id, String displayTitle, String organizationState, Instant createdAt) {}
