package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import java.time.Instant;
import lombok.Builder;

/**
 * 当前租约绑定的可信用户消息。
 *
 * @param id 实际用户消息标识
 * @param content 用户发送的原话，无当前来源时为空
 * @param createdAt 来源入库时间
 * @param independent 所属任务是否独立于既有工作
 * @param ownerId 可信账号
 * @param conversationId 原会话
 * @param taskId 证据所属任务
 * @param userAuthored 来源是否为用户提交的原话
 * @param resumedGoal 默认恢复已存在任务时供范围召回使用的目标
 */
@Builder
public record MemoryEvidenceSource(
    String id,
    String content,
    Instant createdAt,
    boolean independent,
    String resumedGoal,
    String ownerId,
    String conversationId,
    String taskId,
    boolean userAuthored) {

  static MemoryEvidenceSource reviewed(MemoryReviewSource source) {
    return new MemoryEvidenceSource(
        source.messageId(),
        source.content(),
        source.createdAt(),
        true,
        null,
        source.ownerId(),
        source.conversationId(),
        source.taskId(),
        true);
  }

  String recallText() {
    return resumedGoal == null ? content : resumedGoal;
  }

  @Override
  public String toString() {
    return "MemoryEvidenceSource[id=" + id + "]";
  }
}
