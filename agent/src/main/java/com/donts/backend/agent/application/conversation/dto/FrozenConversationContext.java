package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.HistoryWindow;

/** 同一目标修订的历史与工作集冻结。
 * @param history 历史窗口
 * @param workingSet 工作集
 */
public record FrozenConversationContext(
    HistoryWindow history, ConversationContextSnapshot workingSet) {}
