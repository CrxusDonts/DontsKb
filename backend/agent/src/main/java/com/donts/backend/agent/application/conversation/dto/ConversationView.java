package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 会话元数据及具体事项入口；会话没有任务完成状态。
 *
 * @param id        会话ID
 * @param title     标题
 * @param sequence  事件序号
 * @param createdAt 创建时间
 * @param updatedAt 最近活动时间
 * @param approvalMode 会话当前审批模式（default | bypass）
 * @param attention 具体事项入口
 */
@Builder(toBuilder = true)
public record ConversationView(
    String id,
    String title,
    long sequence,
    Instant createdAt,
    Instant updatedAt,
    String approvalMode,
    List<ConversationAttention> attention) {
  public ConversationView {
    attention = attention == null ? List.of() : List.copyOf(attention);
  }
}
