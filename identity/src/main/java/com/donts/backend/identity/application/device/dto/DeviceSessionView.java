package com.donts.backend.identity.application.device.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

/**
 * 授权管理的公开元数据，不包含令牌或其摘要。
 *
 * @param id         设备会话UUID
 * @param clientName 自报名称，不作为信任依据
 * @param createdAt  发放时刻
 * @param expiresAt  到期时刻
 * @param revokedAt  撤销确认时刻，未撤销显式null
 */
public record DeviceSessionView(
    String id,
    String clientName,
    Instant createdAt,
    Instant expiresAt,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant revokedAt) {}
