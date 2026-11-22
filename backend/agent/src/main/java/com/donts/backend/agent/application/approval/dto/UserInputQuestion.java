package com.donts.backend.agent.application.approval.dto;

import java.util.List;
import lombok.Builder;

/**
 * 向用户发起确认的单个结构化问题。
 *
 * @param id                     问题稳定标识
 * @param prompt                 问题正文
 * @param selectionMode          选择模式（single 或 multiple）
 * @param required               是否必答
 * @param allowCustomInput       是否允许用户输入自定义补充内容
 * @param customInputPlaceholder 自定义输入框占位提示
 * @param options                可选预设列表
 */
@Builder(toBuilder = true)
public record UserInputQuestion(
    String id,
    String prompt,
    String selectionMode,
    boolean required,
    boolean allowCustomInput,
    String customInputPlaceholder,
    List<UserInputOption> options) {}
