package com.donts.backend.capture.application.dto;

/**
 * 收集卡片标签视图（区分用户标签与 AI 标签）。
 *
 * @param name   标签名称
 * @param origin 标签来源（user 或 ai）
 */
public record CaptureTagView(String name, String origin) {}
