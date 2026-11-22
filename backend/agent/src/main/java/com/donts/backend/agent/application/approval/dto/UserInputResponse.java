package com.donts.backend.agent.application.approval.dto;

import java.util.List;
import lombok.Builder;

/**
 * 用户针对整组确认问题提交的完整答复。
 *
 * @param skipped     用户是否选择跳过由智能体自行决定
 * @param answers     按问题ID给出的回答列表
 * @param respondedAt 提交答复的时间（ISO-8601）
 */
@Builder(toBuilder = true)
public record UserInputResponse(
    boolean skipped, List<UserInputAnswer> answers, String respondedAt) {}
