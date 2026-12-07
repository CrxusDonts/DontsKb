package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateEvent;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateItem;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import java.time.Clock;
import java.util.List;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** 在个人记忆持久化事务内统一构造并发布 {@code memory_updated} 会话 SSE 事件。 */
@Component
public class PersonalMemoryEventPublisher {
  /** 会话事件追加组件（事务提交后自动唤醒 SSE 观察者）。 */
  private final ConversationEvents events;

  /** 会话行锁与归属核验入口（用于后台异步沉淀提交前确认会话仍存在）。 */
  private final ConversationMapper conversations;

  /** 实时事件时间戳时钟。 */
  private final Clock clock;

  /** Spring 自动装配构造器。 */
  @Autowired
  public PersonalMemoryEventPublisher(
      ObjectProvider<ConversationEvents> eventsProvider,
      ObjectProvider<ConversationMapper> conversationsProvider) {
    this(
        eventsProvider == null ? null : eventsProvider.getIfAvailable(),
        conversationsProvider == null ? null : conversationsProvider.getIfAvailable(),
        Clock.systemUTC());
  }

  /** 显式依赖构造器，便于单元测试验证事件载荷与时间戳。 */
  PersonalMemoryEventPublisher(
      ConversationEvents events, ConversationMapper conversations, Clock clock) {
    this.events = events;
    this.conversations = conversations;
    this.clock = clock == null ? Clock.systemUTC() : clock;
  }

  /** 在前台 {@code memory} 工具写入事务内发布单条实时变更事件（调用方已持有会话行锁）。 */
  void publishToolMutation(String conversationId, String taskId, MemoryUpdateItem item) {
    if (events == null || StringUtils.isBlank(conversationId) || item == null) {
      return;
    }
    appendEvent(conversationId, taskId, MemoryUpdateEvent.SOURCE_TOOL, List.of(item));
  }

  /** 在后台回顾提交事务内发布单批汇总变更事件；若来源会话已删除或无会话标识则安全跳过。 */
  void publishBackgroundMutations(
      String ownerId, String conversationId, String taskId, List<MemoryUpdateItem> items) {
    if (events == null || StringUtils.isBlank(conversationId) || items == null || items.isEmpty()) {
      return;
    }
    if (conversations != null && conversations.lockConversation(ownerId, conversationId) == null) {
      return;
    }
    appendEvent(conversationId, taskId, MemoryUpdateEvent.SOURCE_BACKGROUND, items);
  }

  private void appendEvent(
      String conversationId, String taskId, String source, List<MemoryUpdateItem> items) {
    MemoryUpdateEvent updateEvent =
        MemoryUpdateEvent.builder()
            .taskId(taskId)
            .source(source)
            .items(items)
            .occurredAt(clock.instant())
            .build();
    EventPayload payload = EventPayload.builder().memoryUpdate(updateEvent).build();
    events.append(taskId, conversationId, ConversationEventKind.MEMORY_UPDATED, payload);
  }

  /** 构造新建生效个人记忆的变更回执项。 */
  static MemoryUpdateItem savedItem(String id, String topic, String content, long revision) {
    return MemoryUpdateItem.builder()
        .id(id)
        .topic(StringUtils.defaultString(topic))
        .content(StringUtils.defaultString(content))
        .revision(revision)
        .action(MemoryUpdateItem.ACTION_SAVED)
        .revoked(false)
        .build();
  }

  /** 构造更新或晋升生效个人记忆的变更回执项。 */
  static MemoryUpdateItem updatedItem(String id, String topic, String content, long revision) {
    return MemoryUpdateItem.builder()
        .id(id)
        .topic(StringUtils.defaultString(topic))
        .content(StringUtils.defaultString(content))
        .revision(revision)
        .action(MemoryUpdateItem.ACTION_UPDATED)
        .revoked(false)
        .build();
  }

  /** 构造已撤回/遗忘个人记忆的变更回执项。 */
  static MemoryUpdateItem forgottenItem(String id, String topic, long revision) {
    return MemoryUpdateItem.builder()
        .id(id)
        .topic(StringUtils.defaultString(topic))
        .content("")
        .revision(revision)
        .action(MemoryUpdateItem.ACTION_FORGOTTEN)
        .revoked(true)
        .build();
  }
}
