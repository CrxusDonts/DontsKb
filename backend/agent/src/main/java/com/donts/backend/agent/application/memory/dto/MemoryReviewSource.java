package com.donts.backend.agent.application.memory.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 由服务端持久记录核实的独立用户原话；正文只供本次分析，不进入日志或队列表。
 *
 * @param ownerId 可信账号
 * @param conversationId 原话所属会话
 * @param taskId 核验关联的独立任务
 * @param messageId 原始用户消息标识
 * @param createdAt 来源入库时间
 * @param content 原始用户正文
 */
@Builder
public record MemoryReviewSource(
    String ownerId,
    String conversationId,
    String taskId,
    String messageId,
    Instant createdAt,
    String content) {
  @Override
  public String toString() {
    return "MemoryReviewSource[messageId=" + messageId + "]";
  }
}
