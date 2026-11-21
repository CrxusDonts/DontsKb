package com.donts.backend.capture.application.dto;

/**
 * 幂等创建收集卡片返回结果。
 *
 * @param id       收集卡片主键
 * @param revision 当前卡片修订号
 * @param capture  完整收集卡片详情视图
 */
public record CaptureCreateResult(String id, long revision, CaptureDetailView capture) {}
