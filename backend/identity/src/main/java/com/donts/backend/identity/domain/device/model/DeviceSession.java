package com.donts.backend.identity.domain.device.model;

import java.time.Instant;

/**
 * 可管理的设备会话元数据，令牌仍只由Sa-Token存于Redis。
 *
 * @param id         公开的设备会话UUID，同时用于服务端设备类型隔离
 * @param ownerId    可信账号
 * @param clientName 设备自报名称，不作为信任依据
 * @param createdAt  实际发放时刻
 * @param expiresAt  不透明会话到期时刻
 * @param revokedAt  撤销确认时刻，未撤销为空
 */
public record DeviceSession(
    String id,
    String ownerId,
    String clientName,
    Instant createdAt,
    Instant expiresAt,
    Instant revokedAt) {}
