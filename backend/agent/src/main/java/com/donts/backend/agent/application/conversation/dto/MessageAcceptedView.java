package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.task.dto.TaskView;

/**
 * 统一会话消息入口（POST /api/v1/agent/conversations/{id}/messages）的公开受理回执。
 *
 * @param resolution 权威分派结果编码（replied | task_created | task_steered | task_resumed | clarification_needed）
 * @param userMessage 持久化的用户消息视图
 * @param assistantMessage 立即可见的助手状态答复或澄清提问消息，异步任务路径时可为 null
 * @param task 关联创建、引导或恢复后的最新任务快照，纯答复或待澄清时为 null
 * @param sequence 本次提交所覆盖的最新会话事件序号
 */
public record MessageAcceptedView(
    String resolution,
    ConversationMessageView userMessage,
    ConversationMessageView assistantMessage,
    TaskView task,
    long sequence) {}
