package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.UUID;

/** Transaction-local operations on the current bounded message. */
final class StreamMessages {
  /** 消息与片段存储。 */
  private final AgentMapper mapper;

  /** 同事务会话事件。 */
  private final ConversationEvents events;

  StreamMessages(AgentMapper mapper, ConversationEvents events) {
    this.mapper = mapper;
    this.events = events;
  }

  String current(ExecutionLease lease) {
    String id =
        mapper.openStreamMessageForGoal(lease.ownerId(), lease.taskId(), lease.goalRevision());
    if (id == null) {
      close(lease);
      id = UUID.randomUUID().toString();
      mapper.insertStreamMessage(lease, id);
    }
    return id;
  }

  void close(ExecutionLease lease) {
    close(lease.ownerId(), lease.taskId(), lease.conversationId());
  }

  void close(String owner, String task, String conversation) {
    String id = mapper.openStreamMessage(owner, task);
    if (id == null) {
      return;
    }
    EventPayload payload = EventPayload.builder().messageId(id).build();
    long sequence =
        events.appendWithSequence(
            task, conversation, ConversationEventKind.MESSAGE_CLOSED, payload);
    if (mapper.closeStreamMessage(id, sequence) != 1) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  void text(ExecutionLease lease, String id, String text) {
    if (mapper.appendStreamMessage(id, text) != 1) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    EventPayload payload = EventPayload.builder().text(text).messageId(id).build();
    events.append(
        lease.taskId(), lease.conversationId(), ConversationEventKind.MESSAGE_DELTA, payload);
  }
}
