package com.donts.backend.capture.application.dto;

/**
 * 收集箱使用中标签及其未回收卡片计数。
 *
 * @param name  标签名称
 * @param count 未回收卡片数量
 */
public record CaptureTagSummary(String name, long count) {}
