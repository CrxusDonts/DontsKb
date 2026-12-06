package com.donts.backend.agent.application.memory.dto;

import java.util.List;

/**
 * 跨会话情景记忆混合检索与近况浏览请求。
 *
 * @param queries 去重后的原始检索词列表（0..4 条，用于语义向量化）
 * @param substringTerms 适用 {@code LIKE '%term%'} 与 {@code pg_trgm} 索引的词项（≥3 字符字母数字及 ≥2 字符汉字词项）
 * @param exactWordTerms 适用词边界正则 {@code \mterm\M} 的 2 字符拉丁/ASCII 词项
 * @param recentDays 可选时间窗口天数（1..365；queries 为空时表示纯近况浏览）
 */
public record EpisodeSearchQuery(
    List<String> queries,
    List<String> substringTerms,
    List<String> exactWordTerms,
    Integer recentDays) {
  /** 保障各词项集合不可变。 */
  public EpisodeSearchQuery {
    queries = queries == null ? List.of() : List.copyOf(queries);
    substringTerms = substringTerms == null ? List.of() : List.copyOf(substringTerms);
    exactWordTerms = exactWordTerms == null ? List.of() : List.copyOf(exactWordTerms);
  }

  /** 判断是否包含任意稀疏匹配词项。 */
  public boolean hasSparseTerms() {
    return !substringTerms.isEmpty() || !exactWordTerms.isEmpty();
  }
}
