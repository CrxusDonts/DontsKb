package com.donts.backend.agent.infrastructure.persistence.embedding;

import java.time.Instant;
import lombok.Builder;

/** 后台向量化待处理工作项投影（个人记忆或历史情景任务）。 */
public sealed interface EmbeddingWorkItem
    permits EmbeddingWorkItem.MemoryItem, EmbeddingWorkItem.EpisodeItem {
  /** 返回源记录主键标识（个人记忆 ID 或任务 ID）。 */
  String id();

  /** 返回源记录最近更新时间。 */
  Instant sourceUpdatedAt();

  /** 返回已有向量索引的内容哈希，尚未建索引时为 {@code null}。 */
  String existingContentHash();

  /** 返回已有向量索引的空间指纹，尚未建索引时为 {@code null}。 */
  String existingFingerprint();

  /**
   * 个人长期记忆待向量化投影。
   *
   * @param id 个人记忆标识
   * @param topic 偏好主题
   * @param scope 可选适用场景
   * @param content 记忆正文内容
   * @param sourceUpdatedAt 源记忆最近更新时间
   * @param existingContentHash 已有向量记录的内容哈希
   * @param existingFingerprint 已有向量记录的空间指纹
   */
  @Builder
  record MemoryItem(
      String id,
      String topic,
      String scope,
      String content,
      Instant sourceUpdatedAt,
      String existingContentHash,
      String existingFingerprint)
      implements EmbeddingWorkItem {}

  /**
   * 历史情景任务待向量化投影。
   *
   * @param id 任务标识
   * @param conversationId 所属会话标识
   * @param conversationTitle 会话标题
   * @param goal 任务目标摘要（至多 500 字）
   * @param deliveryLabels 交付物标签串联文本
   * @param answer 任务最终结论摘要（至多 1500 字）
   * @param sourceUpdatedAt 源任务最近更新时间
   * @param existingContentHash 已有向量记录的内容哈希
   * @param existingFingerprint 已有向量记录的空间指纹
   */
  @Builder
  record EpisodeItem(
      String id,
      String conversationId,
      String conversationTitle,
      String goal,
      String deliveryLabels,
      String answer,
      Instant sourceUpdatedAt,
      String existingContentHash,
      String existingFingerprint)
      implements EmbeddingWorkItem {}
}
