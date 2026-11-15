package com.donts.backend.agent.application.conversation.dto;

import java.util.List;
import lombok.Builder;

/** 工作集内完整事实与被省略的条目数量。
 * @param entries 完整条目
 * @param omitted 省略数量
 * @param omissionReason 省略原因
 */
@Builder
public record ConversationContextSnapshot(
    List<WorkingSetEntry> entries, int omitted, String omissionReason) {
  public ConversationContextSnapshot {
    entries = List.copyOf(entries);
  }
}
