package com.donts.backend.agent.application.approval.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.util.List;
import lombok.Builder;

/**
 * 向前端展示的 user_input 提案完整详情。
 *
 * @param title     确认卡片标题
 * @param context   发起确认的背景说明
 * @param questions 问题列表
 * @param response  已提交的用户回复（未回复时为 null）
 */
@JsonInclude(Include.ALWAYS)
@Builder(toBuilder = true)
public record UserInputDetail(
    String title, String context, List<UserInputQuestion> questions, UserInputResponse response) {}
