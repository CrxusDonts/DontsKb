package com.donts.backend.agent.infrastructure.execution.embedding;

import com.donts.backend.agent.application.embedding.EmbeddingConfigResolver;
import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.application.embedding.port.ToolSemanticSearch;
import com.donts.backend.agent.infrastructure.engine.embedding.EmbeddingVectors;
import com.donts.backend.agent.infrastructure.persistence.embedding.ToolSimilarityMapper;
import com.donts.backend.common.json.JsonUtils;
import com.google.common.cache.Cache;
import com.google.common.cache.CacheBuilder;
import com.google.common.collect.Lists;
import com.google.common.util.concurrent.UncheckedExecutionException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;

/** 复用账号启用的向量空间。精确名称不走此路径，静态定义按内容缓存，不缓存授权或检索结果。 */
@Component
@RequiredArgsConstructor
public class ToolVectorRanking implements ToolSemanticSearch {
  /** 模型、维度、账号或摘要改变时自动失效。 */
  private final Cache<CatalogKey, String> catalogs =
      CacheBuilder.newBuilder().maximumSize(128).expireAfterWrite(Duration.ofMinutes(30)).build();

  /** 当前账号的语义检索配置。 */
  private final EmbeddingConfigResolver configs;

  /** 沿用已配置的向量协议与短期查询缓存。 */
  private final EmbeddingClient client;

  /** 只在计算余弦时占用数据库连接。 */
  private final ToolSimilarityMapper mapper;

  @Override
  public Map<String, Double> similarities(
      String ownerId, String query, Map<String, String> descriptions) {
    if (descriptions.isEmpty()) {
      return Map.of();
    }
    try {
      ResolvedEmbeddingConfig config = configs.resolveActive(ownerId).orElse(null);
      if (config == null) {
        return Map.of();
      }
      EmbeddingBatchResult batch =
          client.embedQueriesCached(ownerId, config, List.of(query)).orElse(null);
      if (batch == null || batch.vectors().size() != 1) {
        return Map.of();
      }
      List<String> names = descriptions.keySet().stream().sorted().toList();
      List<String> texts = names.stream().map(descriptions::get).toList();
      CatalogKey key =
          new CatalogKey(ownerId, config.fingerprintForDimension(batch.dimensions()), texts);
      String vector = EmbeddingVectors.toPgLiteral(batch.vectors().getFirst());
      String documents = catalogs.get(key, () -> encode(config, texts, batch.dimensions()));
      List<Double> scores = mapper.cosine(vector, documents);
      if (scores.size() != names.size()) {
        return Map.of();
      }
      Map<String, Double> result = new HashMap<>();
      for (int i = 0; i < scores.size(); i++) {
        Double value = scores.get(i);
        if (value != null && Double.isFinite(value)) {
          result.put(names.get(i), value);
        }
      }
      return result;
    } catch (DataAccessException
        | EmbeddingCallException
        | ExecutionException
        | UncheckedExecutionException unavailable) {
      return Map.of();
    }
  }

  private String encode(ResolvedEmbeddingConfig config, List<String> texts, int dimensions) {
    List<String> documents = new ArrayList<>();
    for (List<String> part : Lists.partition(texts, 16)) {
      EmbeddingBatchResult batch =
          client.embed(config, part, EmbeddingTaskType.RETRIEVAL_DOCUMENT, Duration.ofSeconds(5));
      if (batch.dimensions() != dimensions || batch.vectors().size() != part.size()) {
        throw new EmbeddingCallException("invalid_response");
      }
      for (float[] vector : batch.vectors()) {
        documents.add(EmbeddingVectors.toPgLiteral(vector));
      }
    }
    return JsonUtils.toJson(documents);
  }

  /** 按账户及向量空间隔离的工具摘要缓存键。
   *
   * @param ownerId 账号
   * @param fingerprint 实际向量空间
   * @param texts 按工具名排序的摘要
   */
  private record CatalogKey(String ownerId, String fingerprint, List<String> texts) {}
}
