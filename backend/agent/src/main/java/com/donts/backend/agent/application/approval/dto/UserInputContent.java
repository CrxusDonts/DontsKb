package com.donts.backend.agent.application.approval.dto;

import java.util.List;
import lombok.Builder;

/**
 * 持久化在 user_input 提案正文中的问题定义集合。
 *
 * @param title     确认卡片标题
 * @param context   发起确认的背景说明（可为空）
 * @param questions 问题列表
 */
@Builder(toBuilder = true)
public record UserInputContent(String title, String context, List<UserInputQuestion> questions) {}
