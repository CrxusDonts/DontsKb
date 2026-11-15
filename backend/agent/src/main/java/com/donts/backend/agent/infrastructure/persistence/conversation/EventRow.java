package com.donts.backend.agent.infrastructure.persistence.conversation;

import java.time.Instant;
import lombok.Builder;

/**
 * 持久化会话事件，供增量订阅按序重放。
 *
 * @param eventId        事件唯一标识
 * @param conversationId 所属会话标识
 * @param taskId         所属任务标识
 * @param sequence       会话内递增序号
 * @param kind           事件类型编码
 * @param payload        事件载荷 JSON
 * @param occurredAt     事件发生时刻
 */
@Builder
public record EventRow(
    String eventId,
    String conversationId,
    String taskId,
    long sequence,
    String kind,
    String payload,
    Instant occurredAt) {}
