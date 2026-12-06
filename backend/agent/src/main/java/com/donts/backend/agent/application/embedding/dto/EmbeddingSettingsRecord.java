package com.donts.backend.agent.application.embedding.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 账号级语义检索配置持久化记录。
 *
 * @param ownerId 所属账号标识
 * @param enabled 是否启用语义检索与后台向量化
 * @param providerId 引用的模型服务商标识
 * @param modelName 向量模型 ID
 * @param dimensions 可选输出维度（空表示使用模型默认维度）
 * @param revision 乐观锁修订号
 * @param updatedAt 最近更新时间
 */
@Builder
public record EmbeddingSettingsRecord(
    String ownerId,
    boolean enabled,
    String providerId,
    String modelName,
    Integer dimensions,
    long revision,
    Instant updatedAt) {}
