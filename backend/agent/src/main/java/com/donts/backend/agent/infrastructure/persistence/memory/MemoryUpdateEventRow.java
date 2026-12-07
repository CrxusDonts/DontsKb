package com.donts.backend.agent.infrastructure.persistence.memory;

import java.time.Instant;

/**
 * 会话 {@code memory_updated} 增量事件持久化投影行。
 *
 * @param eventId 事件唯一标识
 * @param taskId 关联任务标识，可为空
 * @param sequence 会话内单调递增事件序号
 * @param payloadJson 事件载荷原始 JSON 字符串
 * @param occurredAt 事件入库时间
 */
record MemoryUpdateEventRow(
    String eventId, String taskId, long sequence, String payloadJson, Instant occurredAt) {}
