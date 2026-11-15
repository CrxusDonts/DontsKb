package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 会话增量事件的公开载荷。
 *
 * @param schemaVersion  事件协议版本号
 * @param eventId        全局事件标识
 * @param conversationId 所属会话标识
 * @param taskId         所属任务标识
 * @param sequence       会话内单调递增的事件序号，用于增量同步
 * @param occurredAt     事件发生时刻，对外采用 ISO 8601 UTC 字符串
 * @param kind           业务类型的稳定字符串编码
 * @param payload        与事件类型对应的公开载荷
 */
@Builder
public record AgentEventView(
    int schemaVersion,
    String eventId,
    String conversationId,
    String taskId,
    long sequence,
    Instant occurredAt,
    String kind,
    EventPayload payload) {}
