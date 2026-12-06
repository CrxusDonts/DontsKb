package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.embedding.dto.QueryEmbeddings;
import com.donts.backend.agent.application.embedding.port.QueryEmbeddingResolver;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceListPage;
import com.donts.backend.agent.domain.memory.service.HybridRankFusion;
import com.donts.backend.agent.infrastructure.engine.embedding.EmbeddingVectors;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** 超额个人长期记忆 {@code memory(action="list", query=...)} 混合检索器（子串稀疏路 + pgvector 稠密路 + RRF，无时间衰减）。 */
@Component
class PersonalMemoryHybridSearch {
  /** 稀疏路和稠密路各自参与 RRF 融合的候选上限。 */
  static final int CANDIDATE_LIMIT = 30;

  /** 稠密向量余弦距离上限（对应余弦相似度 >= 0.22）。 */
  static final double MAX_COSINE_DISTANCE = 0.78d;

  /** pgvector 稠密检索 Mapper。 */
  private final HybridMemorySearchMapper hybridMapper;

  /** 检索期查询向量化解析器。 */
  private final QueryEmbeddingResolver queryEmbeddings;

  /** 参考时钟（个人记忆不衰减，仅用于标准 RRF 入参）。 */
  private final Clock clock;

  /** Spring 自动装配构造器。 */
  @Autowired
  PersonalMemoryHybridSearch(
      ObjectProvider<HybridMemorySearchMapper> hybridMapperProvider,
      ObjectProvider<QueryEmbeddingResolver> queryEmbeddingsProvider) {
    this(
        hybridMapperProvider == null ? null : hybridMapperProvider.getIfAvailable(),
        queryEmbeddingsProvider == null ? null : queryEmbeddingsProvider.getIfAvailable(),
        Clock.systemUTC());
  }

  /** 显式依赖构造器，便于单元测试验证降级与融合顺序。 */
  PersonalMemoryHybridSearch(
      HybridMemorySearchMapper hybridMapper, QueryEmbeddingResolver queryEmbeddings, Clock clock) {
    this.hybridMapper = hybridMapper;
    this.queryEmbeddings = queryEmbeddings;
    this.clock = clock == null ? Clock.systemUTC() : clock;
  }

  /** 在当前事务内执行超额个人记忆混合检索；Embedding 未启用、失败或尚无匹配向量时无缝回退为子串筛选。 */
  PreferenceListPage search(
      String owner, List<PersonalMemoryCandidateRow> rows, String query, int offset, int limit) {
    List<PreferenceCandidate> allCandidates = new ArrayList<>(rows.size());
    Map<String, PreferenceCandidate> candidateById = new LinkedHashMap<>(rows.size());
    Map<String, Instant> updatedAtById = new LinkedHashMap<>(rows.size());
    for (PersonalMemoryCandidateRow row : rows) {
      PreferenceCandidate candidate = row.candidate();
      allCandidates.add(candidate);
      candidateById.put(candidate.id(), candidate);
      updatedAtById.put(candidate.id(), row.updatedAt());
    }

    List<PreferenceCandidate> sparseMatched =
        PreferenceRecallProjector.filterCandidates(allCandidates, query);
    if (hybridMapper == null || queryEmbeddings == null) {
      return PreferenceRecallProjector.paginate(sparseMatched, offset, limit);
    }
    QueryEmbeddings denseQuery =
        queryEmbeddings.embedQueries(owner, List.of(query.strip())).orElse(null);
    if (denseQuery == null || denseQuery.vectors().isEmpty()) {
      return PreferenceRecallProjector.paginate(sparseMatched, offset, limit);
    }

    int dim = denseQuery.dimensions();
    if (EmbeddingVectors.isHnswIndexedDimension(dim)) {
      hybridMapper.enableRelaxedHnswScan();
    }
    String vectorLiteral = EmbeddingVectors.toPgLiteral(denseQuery.vectors().getFirst());
    List<RankedCandidate> denseHits =
        hybridMapper.searchDenseMemories(
            owner,
            denseQuery.fingerprint(),
            dim,
            vectorLiteral,
            MAX_COSINE_DISTANCE,
            CANDIDATE_LIMIT);
    if (denseHits.isEmpty()) {
      return PreferenceRecallProjector.paginate(sparseMatched, offset, limit);
    }

    List<String> sparseTopIds =
        sparseMatched.stream().limit(CANDIDATE_LIMIT).map(PreferenceCandidate::id).toList();
    List<String> denseIds = new ArrayList<>(denseHits.size());
    for (RankedCandidate hit : denseHits) {
      if (candidateById.containsKey(hit.id())) {
        denseIds.add(hit.id());
        updatedAtById.putIfAbsent(hit.id(), hit.updatedAt());
      }
    }
    if (denseIds.isEmpty()) {
      return PreferenceRecallProjector.paginate(sparseMatched, offset, limit);
    }

    int fusionLimit = sparseTopIds.size() + denseIds.size();
    List<String> fusedIds =
        HybridRankFusion.fuse(
            sparseTopIds, List.of(denseIds), updatedAtById, clock.instant(), false, fusionLimit);
    List<PreferenceCandidate> ordered = new ArrayList<>(fusedIds.size());
    Set<String> seen = new LinkedHashSet<>(fusedIds.size());
    for (String id : fusedIds) {
      PreferenceCandidate candidate = candidateById.get(id);
      if (candidate != null && seen.add(id)) {
        ordered.add(candidate);
      }
    }
    for (PreferenceCandidate extra : sparseMatched) {
      if (seen.add(extra.id())) {
        ordered.add(extra);
      }
    }
    return PreferenceRecallProjector.paginate(ordered, offset, limit);
  }
}
