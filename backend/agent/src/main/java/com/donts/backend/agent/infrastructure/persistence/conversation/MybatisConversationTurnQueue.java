package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationTurnJob;
import com.donts.backend.agent.application.conversation.port.ConversationTurnQueue;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisConversationTurnQueue implements ConversationTurnQueue {
  /** 持久队列 SQL 入口。 */
  private final ConversationTurnQueueMapper mapper;

  @Override
  public void insert(ConversationTurnJob job) {
    mapper.insert(job);
  }

  @Override
  public Optional<ConversationTurnJob> find(String owner, String conversation, String operation) {
    return Optional.ofNullable(mapper.find(owner, conversation, operation));
  }

  @Override
  @Transactional
  public Optional<ConversationTurnJob> claim() {
    return Optional.ofNullable(mapper.claim(UUID.randomUUID().toString()));
  }

  @Override
  public boolean lockValid(ConversationTurnJob job) {
    return mapper.lockValid(job.id(), job.leaseToken());
  }

  @Override
  public void finish(ConversationTurnJob job, boolean success) {
    if (mapper.finish(job.id(), job.leaseToken(), success ? "completed" : "failed") != 1) {
      throw new IllegalStateException("Conversation turn lease lost");
    }
  }

  @Override
  public boolean hasPending(String owner, String conversation) {
    return mapper.hasPending(owner, conversation);
  }
}
