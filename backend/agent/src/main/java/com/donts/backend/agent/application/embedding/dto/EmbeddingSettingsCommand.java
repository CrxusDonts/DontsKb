package com.donts.backend.agent.application.embedding.dto;

import lombok.Builder;

/**
 * 更新账号级语义检索配置的命令。
 *
 * @param operationId 幂等操作 UUID
 * @param baseRevision 调用方读取到的基准修订号
 * @param enabled 是否启用语义检索
 * @param providerId 引用的模型服务商标识
 * @param modelName 向量模型 ID
 * @param dimensions 可选输出维度（64..4000，留空表示模型默认）
 */
@Builder
public record EmbeddingSettingsCommand(
    String operationId,
    long baseRevision,
    boolean enabled,
    String providerId,
    String modelName,
    Integer dimensions) {}
