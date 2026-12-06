package com.donts.backend.agent.application.embedding.port;

import com.donts.backend.agent.application.embedding.dto.QueryEmbeddings;
import java.util.List;
import java.util.Optional;

/** 检索期查询文本向量化端口（隔离持久化层与 Embedding 应用配置服务）。 */
public interface QueryEmbeddingResolver {
  /**
   * 为指定账号解析启用中的 Embedding 配置并向量化查询列表；未启用或上游失败时返回空以触发降级。
   *
   * @param ownerId 可信账号标识
   * @param queries 去重后的查询列表（1..4 条）
   * @return 向量化结果与活跃指纹，不可用时返回空
   */
  Optional<QueryEmbeddings> embedQueries(String ownerId, List<String> queries);
}
