package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.port.ConversationAutoTitleStore;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 会话首轮异步自动命名的 MyBatis 持久化适配器。 */
@Repository
@RequiredArgsConstructor
public class MybatisConversationAutoTitleStore implements ConversationAutoTitleStore {
  /** 会话元数据、标题与事件专属 Mapper。 */
  private final ConversationMapper conversations;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  @Override
  @Transactional(readOnly = true)
  public boolean isEligibleForAutoTitle(String ownerId, String conversationId) {
    if (StringUtils.isBlank(ownerId) || StringUtils.isBlank(conversationId)) {
      return false;
    }
    return conversations.isEligibleForAutoTitle(ownerId, conversationId);
  }

  @Override
  @Transactional
  public boolean applyAutoTitle(
      String ownerId, String conversationId, String taskId, String title) {
    if (StringUtils.isBlank(ownerId)
        || StringUtils.isBlank(conversationId)
        || StringUtils.isBlank(taskId)
        || StringUtils.isBlank(title)) {
      return false;
    }
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      return false;
    }
    int updated = conversations.updateAutoTitle(ownerId, conversationId, taskId, title);
    if (updated != 1) {
      return false;
    }
    EventPayload payload = EventPayload.builder().title(title).build();
    events.appendConversationEvent(conversationId, ConversationEventKind.TITLE_CHANGED, payload);
    return true;
  }
}
