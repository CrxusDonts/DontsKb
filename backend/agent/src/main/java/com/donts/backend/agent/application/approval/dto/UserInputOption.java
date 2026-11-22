package com.donts.backend.agent.application.approval.dto;

import lombok.Builder;

/**
 * 向用户确认问题中的单个预设选项。
 *
 * @param id          选项稳定标识
 * @param label       选项展示标题
 * @param description 选项补充说明（可为空）
 * @param recommended 是否为推荐选项
 */
@Builder(toBuilder = true)
public record UserInputOption(String id, String label, String description, boolean recommended) {}
