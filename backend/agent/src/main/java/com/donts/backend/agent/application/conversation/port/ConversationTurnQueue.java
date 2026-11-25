package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.ConversationTurnJob;
import java.util.Optional;

/** 设备会话绑定的持久首轮队列；提交及领取须在数据库事务内完成。 */
public interface ConversationTurnQueue {
  void insert(ConversationTurnJob job);

  Optional<ConversationTurnJob> find(String owner, String conversation, String operation);

  Optional<ConversationTurnJob> claim();

  boolean lockValid(ConversationTurnJob job);

  void finish(ConversationTurnJob job, boolean success);

  boolean hasPending(String owner, String conversation);
}
