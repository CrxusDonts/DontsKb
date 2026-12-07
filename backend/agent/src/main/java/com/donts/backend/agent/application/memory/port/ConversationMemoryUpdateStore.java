package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.conversation.dto.MemoryUpdateEvent;
import java.util.List;

/** 会话级个人记忆变更回执只读查询端口，用于在会话快照中回填实时撤销态的记忆变更记录。 */
public interface ConversationMemoryUpdateStore {
  /**
   * 按事件序号升序读取指定账号与会话最近发生的个人记忆变更回执列表，并按 {@code agent_memories} 当前状态填充 {@code revoked} 字段。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 带实时撤销态的个人记忆变更回执列表，无记录时返回空列表
   */
  List<MemoryUpdateEvent> listByConversation(String ownerId, String conversationId);
}
