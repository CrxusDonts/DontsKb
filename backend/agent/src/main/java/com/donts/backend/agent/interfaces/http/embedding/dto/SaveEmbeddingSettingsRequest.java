package com.donts.backend.agent.interfaces.http.embedding.dto;

import lombok.Builder;

/**
 * 语义检索配置保存请求体。
 *
 * @param operationId 幂等操作 UUID
 * @param baseRevision 基准乐观锁修订号
 * @param enabled 是否启用语义检索
 * @param providerId 引用的模型服务商标识
 * @param modelName 向量模型名称
 * @param dimensions 可选输出维度（64..4000，留空表示模型默认）
 */
@Builder
public record SaveEmbeddingSettingsRequest(
    String operationId,
    Long baseRevision,
    Boolean enabled,
    String providerId,
    String modelName,
    Integer dimensions) {}
