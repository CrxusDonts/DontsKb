package com.donts.backend.agent.infrastructure.persistence.embedding;

import java.time.Instant;
import lombok.Builder;

/** 向量索引写入与时间戳推进载荷。 */
public sealed interface EmbeddingUpsert
    permits EmbeddingUpsert.MemoryWrite, EmbeddingUpsert.EpisodeWrite {
  /**
   * 个人长期记忆向量写入载荷。
   *
   * @param ownerId 所属账号标识
   * @param memoryId 个人记忆标识
   * @param contentHash 格式化文本 SHA-256 哈希
   * @param embeddingFingerprint 向量空间指纹
   * @param embeddingDim 实测向量维度
   * @param vectorLiteral PostgreSQL {@code vector} 文本字面量
   * @param sourceUpdatedAt 源记忆更新时间
   */
  @Builder
  record MemoryWrite(
      String ownerId,
      String memoryId,
      String contentHash,
      String embeddingFingerprint,
      int embeddingDim,
      String vectorLiteral,
      Instant sourceUpdatedAt)
      implements EmbeddingUpsert {}

  /**
   * 历史情景任务向量写入载荷。
   *
   * @param ownerId 所属账号标识
   * @param taskId 任务标识
   * @param conversationId 所属会话标识
   * @param contentHash 格式化文本 SHA-256 哈希
   * @param embeddingFingerprint 向量空间指纹
   * @param embeddingDim 实测向量维度
   * @param vectorLiteral PostgreSQL {@code vector} 文本字面量
   * @param taskUpdatedAt 源任务更新时间
   */
  @Builder
  record EpisodeWrite(
      String ownerId,
      String taskId,
      String conversationId,
      String contentHash,
      String embeddingFingerprint,
      int embeddingDim,
      String vectorLiteral,
      Instant taskUpdatedAt)
      implements EmbeddingUpsert {}
}
