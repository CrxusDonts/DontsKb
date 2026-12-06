package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.embedding.dto.QueryEmbeddings;
import com.donts.backend.agent.application.embedding.port.QueryEmbeddingResolver;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.EpisodeSearchQuery;
import com.donts.backend.agent.application.memory.port.EpisodeMemoryStore;
import com.donts.backend.agent.domain.memory.service.HybridRankFusion;
import com.donts.backend.agent.infrastructure.engine.embedding.EmbeddingVectors;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;

/** 跨会话情景记忆持久化实现：融合 {@code pg_trgm} 稀疏路与 {@code pgvector} 稠密路（RRF + 30 天时间衰减），不可用时自动降级。 */
@Repository
public class MybatisEpisodeMemoryStore implements EpisodeMemoryStore {
  /** 稀疏路和稠密路各自召回的候选池上限。 */
  static final int CANDIDATE_LIMIT = 30;

  /** 跨会话情景记忆最终返回条数上限。 */
  static final int RESULT_LIMIT = 8;

  /** 稠密向量余弦距离上限（对应余弦相似度 >= 0.22）。 */
  static final double MAX_COSINE_DISTANCE = 0.78d;

  /** 负责权限判定、稀疏召回、近况浏览与详情投影的 MyBatis Mapper。 */
  private final EpisodeMemoryMapper mapper;

  /** 可选 pgvector 稠密检索 Mapper。 */
  private final HybridMemorySearchMapper hybridMapper;

  /** 可选检索期查询向量化解析器。 */
  private final QueryEmbeddingResolver queryEmbeddings;

  /** 可选只读事务执行器，保证 HNSW {@code SET LOCAL} 与查询同事务。 */
  private final HybridReadExecutor readExecutor;

  /** 时间衰减计算使用的时钟。 */
  private final Clock clock;

  /** Spring 自动装配构造器。 */
  @Autowired
  public MybatisEpisodeMemoryStore(
      EpisodeMemoryMapper mapper,
      ObjectProvider<HybridMemorySearchMapper> hybridMapperProvider,
      ObjectProvider<QueryEmbeddingResolver> queryEmbeddingsProvider,
      ObjectProvider<HybridReadExecutor> readExecutorProvider) {
    this(
        mapper,
        hybridMapperProvider == null ? null : hybridMapperProvider.getIfAvailable(),
        queryEmbeddingsProvider == null ? null : queryEmbeddingsProvider.getIfAvailable(),
        readExecutorProvider == null ? null : readExecutorProvider.getIfAvailable(),
        Clock.systemUTC());
  }

  /** 向后兼容的单参数构造器，用于仅测试稀疏检索的场景。 */
  public MybatisEpisodeMemoryStore(EpisodeMemoryMapper mapper) {
    this(mapper, null, null, null, Clock.systemUTC());
  }

  /** 显式依赖构造器，便于单元测试精确注入时钟与模拟向量组件。 */
  public MybatisEpisodeMemoryStore(
      EpisodeMemoryMapper mapper,
      HybridMemorySearchMapper hybridMapper,
      QueryEmbeddingResolver queryEmbeddings,
      HybridReadExecutor readExecutor,
      Clock clock) {
    this.mapper = mapper;
    this.hybridMapper = hybridMapper;
    this.queryEmbeddings = queryEmbeddings;
    this.readExecutor = readExecutor;
    this.clock = clock == null ? Clock.systemUTC() : clock;
  }

  @Override
  public List<EpisodeMemoryHit> search(
      UUID ownerId, UUID conversationId, EpisodeSearchQuery query) {
    if (ownerId == null || conversationId == null || query == null) {
      return List.of();
    }
    String owner = ownerId.toString();
    String conversation = conversationId.toString();
    if (!mapper.isAllowed(owner, conversation)) {
      return List.of();
    }
    if (query.queries().isEmpty()) {
      if (query.recentDays() == null) {
        return List.of();
      }
      return runReadOnly(
          () ->
              mapper.findRecentTasks(owner, conversation, query.recentDays(), RESULT_LIMIT).stream()
                  .map(EpisodeMemoryRow::hit)
                  .toList());
    }
    QueryEmbeddings denseQuery =
        hybridMapper != null && queryEmbeddings != null
            ? queryEmbeddings.embedQueries(owner, query.queries()).orElse(null)
            : null;
    return runReadOnly(() -> executeHybridSearch(owner, conversation, query, denseQuery));
  }

  private List<EpisodeMemoryHit> executeHybridSearch(
      String owner, String conversation, EpisodeSearchQuery query, QueryEmbeddings denseQuery) {
    List<RankedCandidate> sparseCandidates =
        query.hasSparseTerms()
            ? mapper.searchSparseCandidates(
                owner,
                conversation,
                query.substringTerms(),
                query.exactWordTerms(),
                query.recentDays(),
                CANDIDATE_LIMIT)
            : List.of();

    List<String> sparseIds = new ArrayList<>(sparseCandidates.size());
    Map<String, Instant> updatedAtById = new LinkedHashMap<>();
    for (RankedCandidate candidate : sparseCandidates) {
      sparseIds.add(candidate.id());
      updatedAtById.put(candidate.id(), candidate.updatedAt());
    }

    List<List<String>> denseRankLists =
        collectDenseRanks(owner, conversation, query.recentDays(), denseQuery, updatedAtById);
    List<String> fusedIds =
        HybridRankFusion.fuse(
            sparseIds, denseRankLists, updatedAtById, clock.instant(), true, RESULT_LIMIT);
    if (fusedIds.isEmpty()) {
      return List.of();
    }

    List<String> highlightTerms = combineHighlightTerms(query);
    List<EpisodeMemoryRow> rows =
        mapper.loadHitsByTaskIds(owner, conversation, fusedIds, highlightTerms);
    Map<String, EpisodeMemoryHit> hitById = new LinkedHashMap<>(rows.size());
    for (EpisodeMemoryRow row : rows) {
      hitById.put(row.taskId(), row.hit());
    }
    List<EpisodeMemoryHit> ordered = new ArrayList<>(fusedIds.size());
    for (String taskId : fusedIds) {
      EpisodeMemoryHit hit = hitById.get(taskId);
      if (hit != null) {
        ordered.add(hit);
      }
    }
    return List.copyOf(ordered);
  }

  private List<List<String>> collectDenseRanks(
      String owner,
      String conversation,
      Integer recentDays,
      QueryEmbeddings denseQuery,
      Map<String, Instant> updatedAtById) {
    if (denseQuery == null || denseQuery.vectors().isEmpty() || hybridMapper == null) {
      return List.of();
    }
    int dim = denseQuery.dimensions();
    if (EmbeddingVectors.isHnswIndexedDimension(dim)) {
      hybridMapper.enableRelaxedHnswScan();
    }
    List<List<String>> denseRankLists = new ArrayList<>(denseQuery.vectors().size());
    for (float[] vector : denseQuery.vectors()) {
      String vectorLiteral = EmbeddingVectors.toPgLiteral(vector);
      List<RankedCandidate> denseHits =
          hybridMapper.searchDenseEpisodes(
              owner,
              conversation,
              denseQuery.fingerprint(),
              dim,
              vectorLiteral,
              recentDays,
              MAX_COSINE_DISTANCE,
              CANDIDATE_LIMIT);
      if (denseHits.isEmpty()) {
        continue;
      }
      List<String> ids = new ArrayList<>(denseHits.size());
      for (RankedCandidate hit : denseHits) {
        ids.add(hit.id());
        updatedAtById.putIfAbsent(hit.id(), hit.updatedAt());
      }
      denseRankLists.add(ids);
    }
    return denseRankLists;
  }

  private static List<String> combineHighlightTerms(EpisodeSearchQuery query) {
    List<String> terms =
        new ArrayList<>(query.substringTerms().size() + query.exactWordTerms().size());
    terms.addAll(query.substringTerms());
    terms.addAll(query.exactWordTerms());
    return terms;
  }

  private <T> T runReadOnly(Supplier<T> action) {
    if (readExecutor != null) {
      return readExecutor.runReadOnly(action);
    }
    return action.get();
  }
}
