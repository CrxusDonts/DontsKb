package com.donts.backend.agent.application.capture.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.time.Instant;
import lombok.Builder;

/**
 * 会话收集动作授权的公开状态。
 *
 * @param id             会话收集授权标识
 * @param conversationId 所属会话标识
 * @param action         已授权或已执行动作的稳定编码
 * @param resourceScope  授权允许的资源范围
 * @param createdAt      创建时刻，对外采用 ISO 8601 UTC 字符串
 * @param expiresAt      授权或提案失效时刻，对外采用 ISO 8601 UTC 字符串
 * @param revokedAt      撤销时刻，尚未撤销时为 null
 * @param currentDevice  此授权是否属于当前可信设备会话
 */
@JsonInclude(Include.ALWAYS)
@Builder
public record CaptureGrantView(
    String id,
    String conversationId,
    String action,
    String resourceScope,
    Instant createdAt,
    Instant expiresAt,
    Instant revokedAt,
    boolean currentDevice) {}
