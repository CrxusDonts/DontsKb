package com.donts.backend.agent.application.embedding.dto;

import java.util.List;

/**
 * 检索期查询向量批次及其对应的向量空间隔离元数据。
 *
 * @param fingerprint 当前模型与维度对应的向量空间指纹
 * @param dimensions 单条查询向量的实际维数
 * @param vectors 按输入查询顺序排列的 L2 归一化向量列表
 */
public record QueryEmbeddings(String fingerprint, int dimensions, List<float[]> vectors) {
  /** 保障查询向量列表不可变。 */
  public QueryEmbeddings {
    vectors = vectors == null ? List.of() : List.copyOf(vectors);
  }
}
