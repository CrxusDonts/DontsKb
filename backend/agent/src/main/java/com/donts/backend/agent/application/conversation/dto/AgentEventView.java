package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 会话增量事件的公开载荷（V2 协议，支持无任务关联的独立会话消息事件）。
 *
 * @param schemaVersion 事件协议版本号（V2 固定为 2）
 * @param eventId 全局事件标识
 * @param conversationId 所属会话标识
 * @param taskId 所属任务标识；独立会话消息事件（如状态查询答复或澄清）为 null
 * @param sequence 会话内单调递增的事件序号，用于增量同步
 * @param occurredAt 事件发生时刻，对外采用 ISO 8601 UTC 字符串
 * @param kind 事件类别的稳定字符串编码
 * @param payload 与事件类型对应的公开载荷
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
    EventPayload payload) {
  /**
   * 当前唯一公开的会话事件协议版本。
   */
  public static final int CURRENT_SCHEMA_VERSION = 2;
}
