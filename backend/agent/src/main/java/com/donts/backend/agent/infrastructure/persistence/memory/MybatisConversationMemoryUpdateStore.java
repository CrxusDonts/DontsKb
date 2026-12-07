package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateEvent;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateItem;
import com.donts.backend.agent.application.memory.port.ConversationMemoryUpdateStore;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;

/** 基于 MyBatis 的会话个人记忆变更回执只读存储，在快照查询事务内按 {@code agent_memories} 实时状态回填撤销标记。 */
@Repository
@RequiredArgsConstructor
@Slf4j
public class MybatisConversationMemoryUpdateStore implements ConversationMemoryUpdateStore {
  /** 单次会话快照最多回填的最近记忆变更事件条数。 */
  static final int MAX_EVENTS = 100;

  /** 会话记忆变更事件与记忆状态查询 Mapper。 */
  private final ConversationMemoryUpdateMapper mapper;

  @Override
  public List<MemoryUpdateEvent> listByConversation(String ownerId, String conversationId) {
    if (StringUtils.isBlank(ownerId) || StringUtils.isBlank(conversationId)) {
      return List.of();
    }
    List<MemoryUpdateEventRow> rows = mapper.listRecentEvents(ownerId, conversationId, MAX_EVENTS);
    if (rows == null || rows.isEmpty()) {
      return List.of();
    }
    List<DecodedEvent> decoded = decodeRows(rows);
    if (decoded.isEmpty()) {
      return List.of();
    }
    Set<String> activeIds = loadActiveMemoryIds(ownerId, decoded);
    List<MemoryUpdateEvent> hydrated = new ArrayList<>(decoded.size());
    for (DecodedEvent entry : decoded) {
      MemoryUpdateEvent raw = entry.event();
      List<MemoryUpdateItem> items = new ArrayList<>(raw.items().size());
      for (MemoryUpdateItem item : raw.items()) {
        boolean revoked = StringUtils.isBlank(item.id()) || !activeIds.contains(item.id());
        MemoryUpdateItem stamped = item.toBuilder().revoked(revoked).build();
        items.add(stamped);
      }
      Instant occurredAt = raw.occurredAt() != null ? raw.occurredAt() : entry.row().occurredAt();
      String taskId = raw.taskId() != null ? raw.taskId() : entry.row().taskId();
      MemoryUpdateEvent rebuilt =
          MemoryUpdateEvent.builder()
              .taskId(taskId)
              .source(raw.source())
              .items(items)
              .occurredAt(occurredAt)
              .build();
      hydrated.add(rebuilt);
    }
    return List.copyOf(hydrated);
  }

  private List<DecodedEvent> decodeRows(List<MemoryUpdateEventRow> rows) {
    List<DecodedEvent> decoded = new ArrayList<>(rows.size());
    for (MemoryUpdateEventRow row : rows) {
      if (row == null || StringUtils.isBlank(row.payloadJson())) {
        continue;
      }
      try {
        EventPayload payload = JsonUtils.fromJson(row.payloadJson(), EventPayload.class);
        if (payload != null
            && payload.memoryUpdate() != null
            && !payload.memoryUpdate().items().isEmpty()) {
          decoded.add(new DecodedEvent(row, payload.memoryUpdate()));
        }
      } catch (RuntimeException failure) {
        log.warn(
            "跳过无法反序列化的记忆变更事件，eventId={} type={}",
            row.eventId(),
            failure.getClass().getSimpleName());
      }
    }
    return decoded;
  }

  private Set<String> loadActiveMemoryIds(String ownerId, List<DecodedEvent> decoded) {
    Set<String> referencedIds = new LinkedHashSet<>();
    for (DecodedEvent entry : decoded) {
      for (MemoryUpdateItem item : entry.event().items()) {
        if (StringUtils.isNotBlank(item.id())) {
          referencedIds.add(item.id());
        }
      }
    }
    if (referencedIds.isEmpty()) {
      return Set.of();
    }
    List<MemoryStatusRow> statuses = mapper.listMemoryStatuses(ownerId, List.copyOf(referencedIds));
    if (statuses == null || statuses.isEmpty()) {
      return Set.of();
    }
    Set<String> activeIds = new LinkedHashSet<>();
    for (MemoryStatusRow status : statuses) {
      if (status != null && status.isActive()) {
        activeIds.add(status.id());
      }
    }
    return activeIds;
  }

  /**
   * 已解码的记忆变更事件与其原始事件行配对。
   *
   * @param row 数据库原始事件行
   * @param event 反序列化后的记忆变更载荷
   */
  private record DecodedEvent(MemoryUpdateEventRow row, MemoryUpdateEvent event) {}
}
