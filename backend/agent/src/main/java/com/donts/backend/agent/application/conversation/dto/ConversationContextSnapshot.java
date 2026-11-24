package com.donts.backend.agent.application.conversation.dto;

import java.util.List;
import lombok.Builder;

/**
 * 当前目标修订冻结的可见短引用集合及省略计数；模型仅能打开此处登记或本会话授权范围内的对象。
 *
 * @param refs 冻结在本轮上下文中的可见短引用列表
 * @param omitted 因数量或字节预算省略的引用数量
 * @param omissionReason 发生省略时的中文说明，未省略时为 null
 */
@Builder(toBuilder = true)
public record ConversationContextSnapshot(
    List<VisibleWorkRef> refs, int omitted, String omissionReason) {
  public ConversationContextSnapshot {
    refs = refs == null ? List.of() : List.copyOf(refs);
  }
}
