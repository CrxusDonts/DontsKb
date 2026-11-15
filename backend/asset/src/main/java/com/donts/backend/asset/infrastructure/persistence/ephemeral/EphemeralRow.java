package com.donts.backend.asset.infrastructure.persistence.ephemeral;

import java.time.Instant;
import lombok.Builder;

/**
 * 临时对象持久化投影。
 * @param assetJson 冻结原始元数据
 * @param operationId 上传操作
 * @param state 生命周期
 * @param expiresAt 期限
 * @param expiredOperationId 确认删除操作
 * @param expiredAt 确认删除时间
 */
@Builder
public record EphemeralRow(
    String assetJson,
    String operationId,
    String state,
    Instant expiresAt,
    String expiredOperationId,
    Instant expiredAt) {}
