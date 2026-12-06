package com.donts.backend.agent.infrastructure.engine.embedding;

import com.donts.backend.agent.application.embedding.EmbeddingConfigResolver;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/** 向量 L2 归一化、维数校验与 PostgreSQL {@code vector} 字面量格式化工具。 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class EmbeddingVectors {
  /** 已建立部分 {@code halfvec} HNSW 表达式索引的主流维度集合。 */
  private static final Set<Integer> HNSW_INDEXED_DIMENSIONS = Set.of(768, 1024, 1536, 3072);

  /** 安全错误码：上游向量响应非法。 */
  private static final String ERROR_INVALID_RESPONSE = "invalid_response";

  /** 校验向量维数、有限性与非零模长，并返回 L2 归一化后的新数组。 */
  public static float[] normalizeL2(float[] raw) {
    if (raw == null
        || raw.length < EmbeddingConfigResolver.MIN_DIMENSIONS
        || raw.length > EmbeddingConfigResolver.MAX_DIMENSIONS) {
      throw new EmbeddingCallException(ERROR_INVALID_RESPONSE);
    }
    double normSquared = 0.0d;
    for (float value : raw) {
      if (!Float.isFinite(value)) {
        throw new EmbeddingCallException(ERROR_INVALID_RESPONSE);
      }
      normSquared += (double) value * (double) value;
    }
    if (!Double.isFinite(normSquared) || normSquared <= 0.0d) {
      throw new EmbeddingCallException(ERROR_INVALID_RESPONSE);
    }
    double invNorm = 1.0d / Math.sqrt(normSquared);
    float[] normalized = new float[raw.length];
    for (int i = 0; i < raw.length; i++) {
      normalized[i] = (float) (raw[i] * invNorm);
    }
    return normalized;
  }

  /** 将浮点向量编码为 PostgreSQL {@code vector} / {@code halfvec} 文本字面量（如 {@code [0.1,0.2]}）。 */
  public static String toPgLiteral(float[] vector) {
    if (vector == null || vector.length == 0) {
      throw new IllegalArgumentException("Vector must not be empty");
    }
    StringBuilder builder = new StringBuilder(vector.length * 10 + 2);
    builder.append('[');
    for (int i = 0; i < vector.length; i++) {
      if (i > 0) {
        builder.append(',');
      }
      builder.append(vector[i]);
    }
    builder.append(']');
    return builder.toString();
  }

  /** 判断指定维度是否存在对应的部分 {@code halfvec} HNSW 表达式索引。 */
  public static boolean isHnswIndexedDimension(int dimension) {
    return HNSW_INDEXED_DIMENSIONS.contains(dimension);
  }
}
