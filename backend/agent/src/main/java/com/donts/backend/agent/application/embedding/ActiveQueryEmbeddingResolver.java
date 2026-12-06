package com.donts.backend.agent.application.embedding;

import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.QueryEmbeddings;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.application.embedding.port.QueryEmbeddingResolver;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

/** 基于账号启用配置与短期缓存客户端的检索期查询向量化实现。 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ActiveQueryEmbeddingResolver implements QueryEmbeddingResolver {
  /** 账号有效 Embedding 配置解析器。 */
  private final EmbeddingConfigResolver configResolver;

  /** 带短期缓存与 5 秒超时的向量化客户端。 */
  private final EmbeddingClient embeddingClient;

  /** 进程内活跃维度与状态注册表。 */
  private final EmbeddingStatusRegistry statusRegistry;

  @Override
  public Optional<QueryEmbeddings> embedQueries(String ownerId, List<String> queries) {
    if (StringUtils.isBlank(ownerId) || queries == null || queries.isEmpty()) {
      return Optional.empty();
    }
    try {
      Optional<ResolvedEmbeddingConfig> resolved = configResolver.resolveActive(ownerId);
      if (resolved.isEmpty()) {
        return Optional.empty();
      }
      ResolvedEmbeddingConfig config = resolved.get();
      Optional<EmbeddingBatchResult> maybeBatch =
          embeddingClient.embedQueriesCached(ownerId, config, queries);
      if (maybeBatch.isEmpty()) {
        return Optional.empty();
      }
      EmbeddingBatchResult batch = maybeBatch.get();
      int dim = batch.dimensions();
      if (batch.vectors() == null
          || batch.vectors().isEmpty()
          || dim < EmbeddingConfigResolver.MIN_DIMENSIONS
          || dim > EmbeddingConfigResolver.MAX_DIMENSIONS) {
        return Optional.empty();
      }
      String fingerprint = config.fingerprintForDimension(dim);
      statusRegistry.recordSuccess(ownerId, config, dim);
      return Optional.of(new QueryEmbeddings(fingerprint, dim, batch.vectors()));
    } catch (RuntimeException failure) {
      log.warn("检索期查询向量化异常降级，owner={} type={}", ownerId, failure.getClass().getSimpleName());
      return Optional.empty();
    }
  }
}
