package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.conversation.dto.MemoryUpdateItem;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;

/**
 * 个人记忆单次写入结果：同时携带面向调用方的结构化回执与可选的会话记忆变更事件项。
 *
 * @param receipt 个人记忆操作结构化回执
 * @param eventItem 实际变更生效记忆时对应的回执项，未发生生效记忆变更时为 null
 */
record MemoryMutationResult(PreferenceReceipt receipt, MemoryUpdateItem eventItem) {
  /** 构造未产生生效记忆变更事件的操作结果。 */
  static MemoryMutationResult withoutEvent(PreferenceReceipt receipt) {
    return new MemoryMutationResult(receipt, null);
  }
}
