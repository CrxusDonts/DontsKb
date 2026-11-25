package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelSelection;

/**
 * 受理时确认的模型版本与输出选项。
 *
 * @param selection 不可变模型选择
 * @param options 生成选项
 * @param revision 会话选择修订
 */
public record ConversationTurnBinding(
    ModelSelection selection, ModelExecutionOptions options, long revision) {}
