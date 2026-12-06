package com.donts.backend.agent.infrastructure.persistence.model;

import java.time.Instant;

/**
 * 存储在 {@code agent_idempotency_operations (scope = 'model_catalog_cursor')} 中的分页游标载荷。
 *
 * @param catalogRevision 游标绑定的目录修订号
 * @param afterProfileId 上一页最后一项模型配置标识
 * @param expiresAt 游标业务过期时刻
 */
public record ModelCatalogCursorReceipt(
    long catalogRevision, String afterProfileId, Instant expiresAt) {}
