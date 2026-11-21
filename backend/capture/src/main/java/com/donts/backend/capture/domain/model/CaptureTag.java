package com.donts.backend.capture.domain.model;

/**
 * 收集卡片上的已关联标签值对象。
 *
 * @param name   标签规范名称
 * @param origin 标签来源（user 或 ai）
 */
public record CaptureTag(String name, TagOrigin origin) {}
