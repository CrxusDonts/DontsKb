package com.donts.backend.capture.infrastructure.persistence;

/**
 * 标签聚合计数查询行投影。
 *
 * @param name  标签名称
 * @param count 关联未回收卡片数
 */
public record CaptureTagCountRow(String name, long count) {}
