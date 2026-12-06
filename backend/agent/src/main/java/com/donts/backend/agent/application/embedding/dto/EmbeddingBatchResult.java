package com.donts.backend.agent.application.embedding.dto;

import java.util.List;

/**
 * 批量文本向量化结果。
 *
 * @param vectors 按输入顺序排列的 L2 归一化向量列表
 * @param dimensions 单条向量的实际维度
 */
public record EmbeddingBatchResult(List<float[]> vectors, int dimensions) {}
