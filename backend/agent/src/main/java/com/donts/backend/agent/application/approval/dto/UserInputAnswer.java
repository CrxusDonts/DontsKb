package com.donts.backend.agent.application.approval.dto;

import java.util.List;
import lombok.Builder;

/**
 * 用户针对单个确认问题提交的回答。
 *
 * @param questionId        对应问题ID
 * @param selectedOptionIds 已选中的预设选项ID列表
 * @param customText        用户输入的自定义文本（可为空）
 */
@Builder(toBuilder = true)
public record UserInputAnswer(
    String questionId, List<String> selectedOptionIds, String customText) {}
