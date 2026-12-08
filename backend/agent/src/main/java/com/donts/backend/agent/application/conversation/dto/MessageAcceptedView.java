package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.task.dto.TaskView;
import lombok.Builder;

/**
 * 统一会话消息入口（POST /api/v1/agent/conversations/{id}/messages）的公开受理回执。
 *
 * @param resolution 权威分派结果编码（replied | task_created | task_steered | task_resumed | task_replaced）
 * @param userMessage 持久化的用户消息视图
 * @param assistantMessage 立即可见的助手状态答复消息，任务路径时为 null
 * @param task 关联创建、引导、恢复或替换后的最新任务快照，纯状态答复时为 null
 * @param supersededTaskId 替换路径中被软标记替代的旧任务标识，普通消息路径为 null
 * @param sequence 本次提交所覆盖的最新会话事件序号
 */
@Builder(toBuilder = true)
public record MessageAcceptedView(
    String resolution,
    ConversationMessageView userMessage,
    ConversationMessageView assistantMessage,
    TaskView task,
    String supersededTaskId,
    long sequence) {
  public MessageAcceptedView(
      String resolution,
      ConversationMessageView userMessage,
      ConversationMessageView assistantMessage,
      TaskView task,
      long sequence) {
    this(resolution, userMessage, assistantMessage, task, null, sequence);
  }

  public static MessageAcceptedView of(
      PostMessageResolution resolution,
      ConversationMessageView userMessage,
      ConversationMessageView assistantMessage,
      TaskView task,
      String supersededTaskId,
      long sequence) {
    return MessageAcceptedView.builder()
        .resolution(resolution.getCode())
        .userMessage(userMessage)
        .assistantMessage(assistantMessage)
        .task(task)
        .supersededTaskId(supersededTaskId)
        .sequence(sequence)
        .build();
  }
}
