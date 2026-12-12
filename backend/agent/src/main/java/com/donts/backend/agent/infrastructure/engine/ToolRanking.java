package com.donts.backend.agent.infrastructure.engine;

import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;
import java.util.regex.Pattern;

/** 先按精确名称定位，再对已授权候选做词项与语义混合排序。 */
public final class ToolRanking {
  /** 英文按词、汉字按重叠双字切分，不依赖特定任务或用户问法。 */
  private static final Pattern WORDS =
      Pattern.compile("[_\\p{L}\\p{N}&&[^\\p{IsHan}]]+|(?=(\\p{IsHan}{2}))");

  /** 避免弱相关的向量单独展开多个定义。 */
  private static final double MIN_SIMILARITY = 0.55;

  /** 一次解析，工具名中的下划线属于标识符本身。 */
  private final List<String> terms;

  ToolRanking(String query) {
    terms = terms(query.toLowerCase(Locale.ROOT));
  }

  boolean exactNames() {
    return !terms.isEmpty() && terms.stream().allMatch(name -> AgentTool.find(name).isPresent());
  }

  List<String> select(List<AgentTool> candidates, Supplier<Map<String, Double>> semantic) {
    if (candidates.isEmpty() || terms.isEmpty() || exactNames()) {
      return candidates.stream().map(AgentTool::getCode).filter(terms::contains).limit(3).toList();
    }
    Map<String, Double> similarities = semantic.get();
    List<Match> ranked =
        candidates.stream()
            .map(tool -> score(tool, terms, similarities.getOrDefault(tool.getCode(), 0.0)))
            .filter(match -> match.score() > 0)
            .sorted(Comparator.comparingDouble(Match::score).reversed().thenComparing(Match::name))
            .toList();
    boolean lexical = ranked.stream().anyMatch(Match::lexical);
    return ranked.stream()
        .filter(match -> match.lexical() == lexical)
        .limit(lexical ? 3 : 1)
        .map(Match::name)
        .toList();
  }

  private static Match score(AgentTool tool, List<String> terms, double cosine) {
    List<String> words = terms(description(tool));
    long matched = terms.stream().filter(words::contains).count();
    return new Match(
        tool.getCode(), matched + (cosine >= MIN_SIMILARITY ? cosine : 0), matched > 0);
  }

  static String description(AgentTool tool) {
    ToolExposure exposure = tool.getExposure();
    return String.join(" ", tool.getCode(), exposure.namespace(), exposure.summary());
  }

  /** 中文双字与其他语言的词项，供内置和外部目录共用。 */
  public static List<String> terms(String query) {
    return WORDS
        .matcher(query)
        .results()
        .map(word -> word.group(1) == null ? word.group() : word.group(1))
        .distinct()
        .toList();
  }

  /** 单个候选的名称与相关度。
   *
   * @param name 工具名
   * @param score 综合匹配分数
   * @param lexical 是否命中了名称或用途中的词项
   */
  private record Match(String name, double score, boolean lexical) {}
}
