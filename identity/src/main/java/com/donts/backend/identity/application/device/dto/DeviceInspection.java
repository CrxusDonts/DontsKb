package com.donts.backend.identity.application.device.dto;

import java.time.Instant;

/**
 * 登录后核对设备名称与状态，不含设备凭据。
 *
 * @param displayName 未受信任的自报名称
 * @param status      pending、approved、denied、consumed或expired
 * @param createdAt   创建时刻
 * @param expiresAt   失效时刻
 */
public record DeviceInspection(
    String displayName, String status, Instant createdAt, Instant expiresAt) {}
