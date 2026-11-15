package com.donts.backend.identity.infrastructure.device;

import java.time.Instant;

/**
 * PostgreSQL授权状态读取结果，不包含原始凭据。
 *
 * @param id           授权请求主键
 * @param deviceHash   设备代码摘要
 * @param userHash     人类代码摘要
 * @param displayName  自报设备名
 * @param state        稳定状态编码
 * @param ownerId      批准或拒绝的可信账号
 * @param createdAt    创建时刻
 * @param expiresAt    失效时刻
 * @param lastPolledAt 上次允许的轮询时刻
 */
public record DeviceRequestRow(
    String id,
    String deviceHash,
    String userHash,
    String displayName,
    String state,
    String ownerId,
    Instant createdAt,
    Instant expiresAt,
    Instant lastPolledAt) {}
