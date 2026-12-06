package com.donts.backend.agent.interfaces.http.embedding.dto;

/**
 * 语义检索连接测试请求体。
 *
 * @param providerId 引用的模型服务商标识
 * @param modelName 待测试的向量模型名称
 * @param dimensions 可选输出维度（64..4000，留空表示模型默认）
 */
public record TestEmbeddingSettingsRequest(
    String providerId, String modelName, Integer dimensions) {}
