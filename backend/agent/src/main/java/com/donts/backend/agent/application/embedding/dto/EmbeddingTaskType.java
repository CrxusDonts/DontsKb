package com.donts.backend.agent.application.embedding.dto;

/** 向量化用途分类（用于 Gemini {@code taskType} 区分文档建索引与检索查询）。 */
public enum EmbeddingTaskType {
  /** 个人记忆或历史任务文档入库索引。 */
  RETRIEVAL_DOCUMENT,
  /** 检索时用户的查询语句。 */
  RETRIEVAL_QUERY
}
