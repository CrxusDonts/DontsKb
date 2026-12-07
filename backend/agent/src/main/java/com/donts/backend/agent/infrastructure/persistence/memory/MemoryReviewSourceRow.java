package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import java.time.Instant;
import lombok.Builder;

/**
 * 后台记忆回顾来源的 MyBatis 单构造器持久化投影，避免多构造器 DTO 触发自动映射歧义。
 *
 * @param ownerId 可信账号标识
 * @param conversationId 来源会话标识
 * @param taskId 来源独立任务标识
 * @param messageId 原始用户消息标识
 * @param createdAt 来源消息创建时间
 * @param content 原始用户消息正文
 * @param assistantContext 来源任务最终答复的有界只读摘录（最多 600 字），可为空
 */
@Builder
public record MemoryReviewSourceRow(
    String ownerId,
    String conversationId,
    String taskId,
    String messageId,
    Instant createdAt,
    String content,
    String assistantContext) {
  /** 通过命名 Builder 转换为应用层 {@link MemoryReviewSource}。 */
  public MemoryReviewSource toSource() {
    return MemoryReviewSource.builder()
        .ownerId(ownerId)
        .conversationId(conversationId)
        .taskId(taskId)
        .messageId(messageId)
        .createdAt(createdAt)
        .content(content)
        .assistantContext(assistantContext)
        .build();
  }
}
