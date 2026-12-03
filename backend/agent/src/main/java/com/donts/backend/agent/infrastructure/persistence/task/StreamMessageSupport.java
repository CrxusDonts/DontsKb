package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.UUID;

/**
 * 参与调用方事务的当前流式消息读写与闭合辅助对象，供流存储、预算预留和任务终态收口共用。
 */
final class StreamMessageSupport {
  /** 流消息持久化 Mapper。 */
  private final TaskStreamMapper streams;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  StreamMessageSupport(TaskStreamMapper streams, ConversationEvents events) {
    this.streams = streams;
    this.events = events;
  }

  /**
   * 取得当前目标修订下未闭合的流消息标识；不存在时先闭合旧修订残留消息再新建一条。
   *
   * @param lease 当前运行租约
   * @return 活跃流消息标识
   */
  String current(RunLease lease) {
    String id =
        streams.openStreamMessageForGoal(lease.ownerId(), lease.taskId(), lease.goalRevision());
    if (id == null) {
      close(lease);
      id = UUID.randomUUID().toString();
      streams.insertStreamMessage(lease, id);
    }
    return id;
  }

  /**
   * 闭合租约所属任务当前打开的流消息（幂等）。
   *
   * @param lease 当前运行租约
   */
  void close(RunLease lease) {
    close(lease.ownerId(), lease.taskId(), lease.conversationId());
  }

  /**
   * 按归属与任务闭合当前打开的流消息并同事务追加 message_closed 事件。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param conversationId 会话标识
   */
  void close(String ownerId, String taskId, String conversationId) {
    String id = streams.openStreamMessage(ownerId, taskId);
    if (id == null) {
      return;
    }
    close(taskId, conversationId, id, false);
  }

  void discard(RunLease lease) {
    String id =
        streams.openStreamMessageForGoal(lease.ownerId(), lease.taskId(), lease.goalRevision());
    if (id != null) {
      close(lease.taskId(), lease.conversationId(), id, true);
    }
  }

  private void close(String taskId, String conversationId, String id, boolean discard) {
    EventPayload payload =
        EventPayload.builder().messageId(id).discarded(discard ? true : null).build();
    long sequence =
        events.appendWithSequence(
            taskId, conversationId, ConversationEventKind.MESSAGE_CLOSED, payload);
    if (streams.closeStreamMessage(id, sequence, discard) != 1) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  /**
   * 向打开的流消息追加正文片段并同事务追加 message_delta 事件。
   *
   * @param lease 当前运行租约
   * @param messageId 流消息标识
   * @param text 增量正文片段
   */
  void appendText(RunLease lease, String messageId, String text) {
    if (streams.appendStreamMessage(messageId, text) != 1) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    EventPayload payload = EventPayload.builder().text(text).messageId(messageId).build();
    events.append(
        lease.taskId(), lease.conversationId(), ConversationEventKind.MESSAGE_DELTA, payload);
  }
}
