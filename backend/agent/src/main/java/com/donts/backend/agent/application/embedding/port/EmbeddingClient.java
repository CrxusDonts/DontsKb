package com.donts.backend.agent.application.embedding.port;

import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import java.time.Duration;
import java.util.List;
import java.util.Optional;

/** 上游 Embedding 向量化客户端端口（支持 OpenAI 兼容与 Gemini 原生协议）。 */
public interface EmbeddingClient {
  /**
   * 同步批量向量化文本，返回 L2 归一化后的向量及实际维度；失败时抛出安全分类 {@code EmbeddingCallException}。
   *
   * @param config 已解析且包含解密密钥的调用配置
   * @param texts 待向量化文本列表（1..16 条）
   * @param taskType 用途类型（文档建索引或查询检索）
   * @param timeout 本次调用超时上限
   * @return 归一化向量批次结果
   */
  EmbeddingBatchResult embed(
      ResolvedEmbeddingConfig config,
      List<String> texts,
      EmbeddingTaskType taskType,
      Duration timeout);

  /**
   * 检索期带短期缓存与 5 秒超时的查询向量化；超时或上游异常时返回空，触发稀疏路无缝降级。
   *
   * @param ownerId 可信账号标识
   * @param config 已解析的调用配置
   * @param queries 去重后的检索查询列表（1..4 条）
   * @return 查询向量批次结果，失败时返回空
   */
  Optional<EmbeddingBatchResult> embedQueriesCached(
      String ownerId, ResolvedEmbeddingConfig config, List<String> queries);
}
