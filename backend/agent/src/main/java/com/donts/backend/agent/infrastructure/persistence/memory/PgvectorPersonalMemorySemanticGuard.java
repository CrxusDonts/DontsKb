package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.embedding.dto.QueryEmbeddings;
import com.donts.backend.agent.application.embedding.port.QueryEmbeddingResolver;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.SemanticDuplicateMatch;
import com.donts.backend.agent.application.memory.port.PersonalMemorySemanticGuard;
import com.donts.backend.agent.infrastructure.engine.embedding.EmbeddingVectors;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 基于 {@code pgvector} 的个人长期记忆写时语义去重门控。
 * 外部向量化请求在数据库事务与写锁之外执行；向量近邻查询仅在极短只读事务内完成，任何不可用或异常均安全降级返回空。
 */
@Component
@Slf4j
public class PgvectorPersonalMemorySemanticGuard implements PersonalMemorySemanticGuard {
  /** 写时语义去重检索返回的最大近邻候选条数。 */
  static final int DEDUP_CANDIDATE_LIMIT = 5;

  /** 候选文本向量化长度上限（与后台索引器保持一致）。 */
  private static final int MAX_QUERY_CHARS = 2_000;

  /** 返回给模型的既有记忆正文摘录长度上限。 */
  private static final int CONTENT_EXCERPT_LIMIT = 160;

  /** 检索期查询向量化解析器。 */
  private final QueryEmbeddingResolver queryEmbeddings;

  /** pgvector 稠密检索 Mapper。 */
  private final HybridMemorySearchMapper hybridMapper;

  /** 个人记忆基础查询 Mapper，用于核对候选记忆的 {@code preference_key} 与最新修订。 */
  private final PersonalMemoryMapper memoryMapper;

  /** 可选只读事务模板，用于为 {@code SET LOCAL hnsw.iterative_scan} 提供短只读事务边界。 */
  private final TransactionTemplate readOnlyTransaction;

  /** Spring 自动装配构造器。 */
  @Autowired
  public PgvectorPersonalMemorySemanticGuard(
      ObjectProvider<QueryEmbeddingResolver> queryEmbeddingsProvider,
      ObjectProvider<HybridMemorySearchMapper> hybridMapperProvider,
      ObjectProvider<PersonalMemoryMapper> memoryMapperProvider,
      ObjectProvider<PlatformTransactionManager> transactionManagerProvider) {
    this(
        queryEmbeddingsProvider == null ? null : queryEmbeddingsProvider.getIfAvailable(),
        hybridMapperProvider == null ? null : hybridMapperProvider.getIfAvailable(),
        memoryMapperProvider == null ? null : memoryMapperProvider.getIfAvailable(),
        transactionManagerProvider == null ? null : transactionManagerProvider.getIfAvailable());
  }

  /** 显式依赖构造器，便于单元测试验证阈值、同键放行与异常降级。 */
  PgvectorPersonalMemorySemanticGuard(
      QueryEmbeddingResolver queryEmbeddings,
      HybridMemorySearchMapper hybridMapper,
      PersonalMemoryMapper memoryMapper,
      PlatformTransactionManager transactionManager) {
    this.queryEmbeddings = queryEmbeddings;
    this.hybridMapper = hybridMapper;
    this.memoryMapper = memoryMapper;
    if (transactionManager != null) {
      TransactionTemplate template = new TransactionTemplate(transactionManager);
      template.setReadOnly(true);
      template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRED);
      this.readOnlyTransaction = template;
    } else {
      this.readOnlyTransaction = null;
    }
  }

  @Override
  public Optional<SemanticDuplicateMatch> findNearDuplicate(
      String ownerId, PreferenceEvidence evidence) {
    if (StringUtils.isBlank(ownerId)
        || evidence == null
        || StringUtils.isBlank(evidence.assertion())
        || queryEmbeddings == null
        || hybridMapper == null
        || memoryMapper == null) {
      return Optional.empty();
    }
    String queryText = formatCandidateText(evidence);
    QueryEmbeddings denseQuery = resolveEmbeddingSafely(ownerId, queryText);
    if (denseQuery == null || denseQuery.vectors().isEmpty()) {
      return Optional.empty();
    }
    String candidateKey = PreferenceValidator.candidatePreferenceKey(evidence);
    try {
      if (readOnlyTransaction != null) {
        Optional<SemanticDuplicateMatch> result =
            readOnlyTransaction.execute(
                status -> lookupNearDuplicate(ownerId, denseQuery, candidateKey));
        return result == null ? Optional.empty() : result;
      }
      return lookupNearDuplicate(ownerId, denseQuery, candidateKey);
    } catch (RuntimeException failure) {
      log.warn("个人记忆写时语义去重查询降级，owner={} type={}", ownerId, failure.getClass().getSimpleName());
      return Optional.empty();
    }
  }

  private QueryEmbeddings resolveEmbeddingSafely(String ownerId, String queryText) {
    try {
      return queryEmbeddings.embedQueries(ownerId, List.of(queryText)).orElse(null);
    } catch (RuntimeException failure) {
      log.warn("个人记忆写时语义去重向量化降级，owner={} type={}", ownerId, failure.getClass().getSimpleName());
      return null;
    }
  }

  private Optional<SemanticDuplicateMatch> lookupNearDuplicate(
      String ownerId, QueryEmbeddings denseQuery, String candidateKey) {
    int dim = denseQuery.dimensions();
    if (EmbeddingVectors.isHnswIndexedDimension(dim)) {
      hybridMapper.enableRelaxedHnswScan();
    }
    String vectorLiteral = EmbeddingVectors.toPgLiteral(denseQuery.vectors().getFirst());
    List<RankedCandidate> hits =
        hybridMapper.searchDenseMemories(
            ownerId,
            denseQuery.fingerprint(),
            dim,
            vectorLiteral,
            MAX_DEDUP_COSINE_DISTANCE,
            DEDUP_CANDIDATE_LIMIT);
    if (hits == null || hits.isEmpty()) {
      return Optional.empty();
    }
    List<String> hitIds = new ArrayList<>(hits.size());
    for (RankedCandidate hit : hits) {
      if (hit != null && StringUtils.isNotBlank(hit.id())) {
        hitIds.add(hit.id());
      }
    }
    if (hitIds.isEmpty()) {
      return Optional.empty();
    }
    List<ActiveMemoryMatchRow> rows = memoryMapper.activeMatchesByIds(ownerId, hitIds);
    if (rows == null || rows.isEmpty()) {
      return Optional.empty();
    }
    Map<String, ActiveMemoryMatchRow> byId = new LinkedHashMap<>(rows.size());
    for (ActiveMemoryMatchRow row : rows) {
      byId.put(row.id(), row);
    }
    for (String hitId : hitIds) {
      ActiveMemoryMatchRow match = byId.get(hitId);
      if (match == null) {
        continue;
      }
      if (candidateKey != null && candidateKey.equals(match.preferenceKey())) {
        continue;
      }
      String excerpt =
          StringUtils.abbreviate(StringUtils.trimToEmpty(match.content()), CONTENT_EXCERPT_LIMIT);
      return Optional.of(
          new SemanticDuplicateMatch(
              match.id(), match.revision(), match.topic(), match.scope(), excerpt));
    }
    return Optional.empty();
  }

  /** 与后台记忆向量化索引器采用相同文本格式，保证余弦距离阈值稳定。 */
  static String formatCandidateText(PreferenceEvidence evidence) {
    String topic = StringUtils.trimToEmpty(evidence.topic());
    String scope = StringUtils.trimToNull(evidence.scope());
    String content = StringUtils.trimToEmpty(evidence.assertion());
    StringBuilder builder = new StringBuilder();
    builder.append("主题：").append(topic);
    if (scope != null) {
      builder.append("\n场景：").append(scope);
    }
    builder.append("\n内容：").append(content);
    return StringUtils.left(builder.toString(), MAX_QUERY_CHARS);
  }
}
