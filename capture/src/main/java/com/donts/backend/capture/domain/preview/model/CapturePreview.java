package com.donts.backend.capture.domain.preview.model;

import java.time.Instant;

/**
 * 独立于卡片业务修订的普通网页元数据状态。
 *
 * @param captureId 原卡片标识
 * @param status    pending/ready/unavailable
 * @param metadata  真实解析结果，尚未完成或失败时null
 * @param errorCode 有限失败编码，成功时null
 * @param checkedAt 实际完成抓取时刻，pending时null
 */
public record CapturePreview(
    String captureId, String status, WebMetadata metadata, String errorCode, Instant checkedAt) {}
