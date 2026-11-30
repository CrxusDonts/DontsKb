package com.donts.backend.agent.application.memory.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.time.Instant;
import lombok.Builder;

/**
 * 用户可检查、更正和撤销的个人记忆。
 *
 * @param id                   个人记忆稳定标识
 * @param content              用户确认的记忆正文，不允许保存凭据
 * @param sourceConversationId 记忆来源会话标识，无关联来源时为 null
 * @param revision             当前资源修订号
 * @param createdAt            创建时刻，对外采用 ISO 8601 UTC 字符串
 * @param updatedAt            最近更新时刻，对外采用 ISO 8601 UTC 字符串
 * @param revokedAt            撤销时刻，尚未撤销时为 null
 * @param sourceTaskId        来源用户消息关联的任务，可为空
 * @param scope               可复用的应用范围，可为空
 */
@JsonInclude(Include.ALWAYS)
@Builder
public record PersonalMemory(
    String id,
    String content,
    String sourceConversationId,
    long revision,
    Instant createdAt,
    Instant updatedAt,
    Instant revokedAt,
    String sourceTaskId,
    String scope) {}
