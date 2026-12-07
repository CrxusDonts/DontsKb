package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 会话内个人记忆变更回执事件载荷（覆盖前台 {@code memory} 工具写入与后台异步回顾沉淀）。
 *
 * @param taskId 触发本次记忆变更的关联任务标识，可为 null
 * @param source 变更来源：{@code tool}（对话工具显式写入）| {@code background}（后台异步回顾提炼）
 * @param items 本次变更涉及的记忆条目列表
 * @param occurredAt 事件发生时间（快照回填时为事件表时间，实时推送时为当前时间）
 */
@Builder(toBuilder = true)
public record MemoryUpdateEvent(
    String taskId, String source, List<MemoryUpdateItem> items, Instant occurredAt) {
  /** 来源编码：前台主 Agent 调用 {@code memory} 工具写入。 */
  public static final String SOURCE_TOOL = "tool";

  /** 来源编码：任务结束后的后台异步回顾沉淀写入。 */
  public static final String SOURCE_BACKGROUND = "background";

  public MemoryUpdateEvent {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
