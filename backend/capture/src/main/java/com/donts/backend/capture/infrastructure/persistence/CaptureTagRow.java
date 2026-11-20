package com.donts.backend.capture.infrastructure.persistence;

/**
 * 收集箱标签表行投影。
 *
 * @param id   标签标识
 * @param name 标签规范名称
 */
public record CaptureTagRow(String id, String name) {}
