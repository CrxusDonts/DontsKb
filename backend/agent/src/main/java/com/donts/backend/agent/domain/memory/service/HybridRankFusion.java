package com.donts.backend.agent.domain.memory.service;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 稀疏路与多查询稠密路的倒数排名融合（RRF，k=60）与可选 30 天时间衰减排序器。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class HybridRankFusion {
  /** RRF 标准平滑常数 k。 */
  static final double RRF_K = 60.0d;

  /** 时间衰减保底权重（陈旧但高度相关的记录仍保留 75% 基准分）。 */
  static final double RECENCY_BASE = 0.75d;

  /** 时间衰减近期加成幅度（当前时刻最高额外加权 25%）。 */
  static final double RECENCY_BONUS = 0.25d;

  /** 情景记忆时间衰减特征尺度（30 天）。 */
  static final double RECENCY_SCALE_DAYS = 30.0d;

  /** 一天对应的毫秒数，用于计算连续小数天数。 */
  private static final double MILLIS_PER_DAY = 86_400_000.0d;

  /** 最终分数降序、更新时间降序、标识升序的确定性比较器。 */
  private static final Comparator<ScoredEntry> ORDER =
      Comparator.comparingDouble(ScoredEntry::score)
          .reversed()
          .thenComparing(ScoredEntry::updatedAt, Comparator.nullsLast(Comparator.reverseOrder()))
          .thenComparing(ScoredEntry::id);

  /**
   * 融合稀疏排名列表与一组稠密排名列表，返回按最终相关性降序排列的前 {@code limit} 条标识。
   *
   * @param sparseIds 稀疏检索候选标识列表（按 1-based 排名有序）
   * @param denseRankLists 一组稠密检索候选标识列表（同一文档跨查询取最佳 1-based 排名）
   * @param updatedAtById 各候选标识对应的更新时间映射（可为空或缺项）
   * @param now 当前参考时间（用于时间衰减计算）
   * @param applyRecencyDecay 是否应用 30 天时间衰减（情景记忆开启，个人记忆关闭）
   * @param limit 返回结果条数上限
   * @return 融合排序后的候选标识列表
   */
  public static List<String> fuse(
      List<String> sparseIds,
      List<List<String>> denseRankLists,
      Map<String, Instant> updatedAtById,
      Instant now,
      boolean applyRecencyDecay,
      int limit) {
    if (limit <= 0) {
      return List.of();
    }
    Map<String, Integer> sparseRanks = indexRanks(sparseIds);
    Map<String, Integer> bestDenseRanks = indexBestDenseRanks(denseRankLists);
    Set<String> candidateIds = new LinkedHashSet<>(sparseRanks.keySet());
    candidateIds.addAll(bestDenseRanks.keySet());
    if (candidateIds.isEmpty()) {
      return List.of();
    }
    Map<String, Instant> safeUpdatedAt = updatedAtById == null ? Map.of() : updatedAtById;
    Instant referenceNow = now == null ? Instant.now() : now;
    List<ScoredEntry> scored = new ArrayList<>(candidateIds.size());
    for (String id : candidateIds) {
      Integer sparseRank = sparseRanks.get(id);
      Integer denseRank = bestDenseRanks.get(id);
      double rrf =
          (sparseRank != null ? 1.0d / (RRF_K + sparseRank) : 0.0d)
              + (denseRank != null ? 1.0d / (RRF_K + denseRank) : 0.0d);
      Instant updatedAt = safeUpdatedAt.get(id);
      double score = applyRecencyDecay ? rrf * recencyFactor(updatedAt, referenceNow) : rrf;
      scored.add(new ScoredEntry(id, score, updatedAt));
    }
    scored.sort(ORDER);
    int resultSize = Math.min(limit, scored.size());
    List<String> result = new ArrayList<>(resultSize);
    for (int i = 0; i < resultSize; i++) {
      result.add(scored.get(i).id());
    }
    return List.copyOf(result);
  }

  private static Map<String, Integer> indexRanks(List<String> ids) {
    Map<String, Integer> ranks = new HashMap<>();
    if (ids == null || ids.isEmpty()) {
      return ranks;
    }
    int rank = 1;
    for (String id : ids) {
      if (id != null && !id.isBlank()) {
        ranks.putIfAbsent(id, rank);
        rank++;
      }
    }
    return ranks;
  }

  private static Map<String, Integer> indexBestDenseRanks(List<List<String>> denseRankLists) {
    Map<String, Integer> bestRanks = new HashMap<>();
    if (denseRankLists == null || denseRankLists.isEmpty()) {
      return bestRanks;
    }
    for (List<String> list : denseRankLists) {
      if (list == null || list.isEmpty()) {
        continue;
      }
      int rank = 1;
      for (String id : list) {
        if (id != null && !id.isBlank()) {
          int currentRank = rank;
          bestRanks.merge(id, currentRank, Math::min);
          rank++;
        }
      }
    }
    return bestRanks;
  }

  private static double recencyFactor(Instant updatedAt, Instant now) {
    if (updatedAt == null) {
      return RECENCY_BASE;
    }
    double ageDays = Math.max(0.0d, Duration.between(updatedAt, now).toMillis() / MILLIS_PER_DAY);
    return RECENCY_BASE + RECENCY_BONUS * Math.exp(-ageDays / RECENCY_SCALE_DAYS);
  }

  /**
   * 融合后的候选条目及排序元数据。
   *
   * @param id 候选文档或任务标识
   * @param score RRF 及可选时间衰减后的综合得分
   * @param updatedAt 候选最后更新时间（同分降序决胜）
   */
  private record ScoredEntry(String id, double score, Instant updatedAt) {}
}
