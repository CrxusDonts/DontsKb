package com.donts.backend.agent.infrastructure.persistence.memory;

import java.time.Instant;

/**
 * 当前租约绑定的可信用户消息。
 *
 * @param id 实际用户消息标识
 * @param content 用户发送的原话，无当前来源时为空
 * @param createdAt 来源入库时间
 * @param independent 所属任务是否独立于既有工作
 * @param resumedGoal 默认恢复已存在任务时供范围召回使用的目标
 */
public record MemoryEvidenceSource(
    String id, String content, Instant createdAt, boolean independent, String resumedGoal) {
  String recallText() {
    return resumedGoal == null ? content : resumedGoal;
  }

  @Override
  public String toString() {
    return "MemoryEvidenceSource[id=" + id + "]";
  }
}
