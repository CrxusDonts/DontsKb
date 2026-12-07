package com.donts.backend.agent.application.memory.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 由服务端持久记录核实的独立用户原话；正文与只读助手答复摘录只供本次分析，不进入日志或队列表。
 *
 * @param ownerId 可信账号
 * @param conversationId 原话所属会话
 * @param taskId 核验关联的独立任务
 * @param messageId 原始用户消息标识
 * @param createdAt 来源入库时间
 * @param content 原始用户正文
 * @param assistantContext 来源任务最终答复的有界只读摘录（仅供消歧，不作为用户偏好证据），可为空
 */
@Builder(toBuilder = true)
public record MemoryReviewSource(
    String ownerId,
    String conversationId,
    String taskId,
    String messageId,
    Instant createdAt,
    String content,
    String assistantContext) {
  /** 兼容不含只读助手答复摘录的历史构造调用。 */
  public MemoryReviewSource(
      String ownerId,
      String conversationId,
      String taskId,
      String messageId,
      Instant createdAt,
      String content) {
    this(ownerId, conversationId, taskId, messageId, createdAt, content, null);
  }

  @Override
  public String toString() {
    return "MemoryReviewSource[messageId=" + messageId + "]";
  }
}
