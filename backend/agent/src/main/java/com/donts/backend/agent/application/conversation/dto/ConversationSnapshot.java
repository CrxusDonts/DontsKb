package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;

/**
 * 会话的完整同步快照。
 *
 * @param conversation 会话当前状态
 * @param tasks        会话中可见的任务快照列表
 * @param sequence     此快照所覆盖的最新会话事件序号
 */
public record ConversationSnapshot(
    ConversationView conversation, List<TaskView> tasks, long sequence) {}
