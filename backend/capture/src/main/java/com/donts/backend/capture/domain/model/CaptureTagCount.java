package com.donts.backend.capture.domain.model;

/**
 * 账号级活跃标签及其未回收卡片计数。
 *
 * @param name  标签名称
 * @param count 关联未回收卡片数量
 */
public record CaptureTagCount(String name, long count) {}
