package com.donts.backend.capture.application.dto;

/**
 * 收集箱标签使用计数汇总项。
 *
 * @param name  标签名称
 * @param count 关联活跃/未回收卡片数量
 */
public record CaptureTagSummary(String name, long count) {}
