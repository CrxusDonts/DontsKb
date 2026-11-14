package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.*;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 单查询读取会话和owner隔离事项JSON的内部投影。
 *
 * @param id            会话ID
 * @param title         标题
 * @param sequence      事件序号
 * @param createdAt     创建时间
 * @param updatedAt     最近活动时间
 * @param attentionJson 事项JSON
 */
@Builder
public record ConversationRow(
    String id,
    String title,
    long sequence,
    Instant createdAt,
    Instant updatedAt,
    String attentionJson) {
  public ConversationView view() {
    return ConversationView.builder()
        .id(id)
        .title(title)
        .sequence(sequence)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .attention(List.of(JsonUtils.fromJson(attentionJson, ConversationAttention[].class)))
        .build();
  }
}
