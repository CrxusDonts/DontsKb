package com.donts.backend.capture.domain.model;

/**
 * 收集箱标签与未回收卡片计数的领域投影。
 *
 * @param name  标签原名
 * @param count 关联的未回收卡片数量
 */
public record CaptureTagCount(String name, long count) {}
