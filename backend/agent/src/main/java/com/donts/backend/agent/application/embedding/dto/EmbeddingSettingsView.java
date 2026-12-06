package com.donts.backend.agent.application.embedding.dto;

import lombok.Builder;

/**
 * 返回给前端设置的账号级语义检索配置视图（不含任何密钥）。
 *
 * @param enabled 是否启用语义检索与后台向量化
 * @param providerId 引用的模型服务商标识
 * @param providerName 服务商展示名称（服务商不存在或已归档时为空）
 * @param providerApiStyle 服务商协议风格（{@code responses} / {@code gemini}）
 * @param providerAvailable 所引用服务商是否仍然存在且未归档
 * @param modelName 向量模型 ID
 * @param dimensions 可选请求输出维度（为空表示模型默认维度）
 * @param revision 乐观锁修订号
 * @param status 当前后台索引进度与可用状态
 */
@Builder
public record EmbeddingSettingsView(
    boolean enabled,
    String providerId,
    String providerName,
    String providerApiStyle,
    boolean providerAvailable,
    String modelName,
    Integer dimensions,
    long revision,
    EmbeddingIndexStatus status) {}
