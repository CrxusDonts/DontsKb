package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceListPage;
import com.donts.backend.agent.domain.memory.service.PreferenceTextSanitizer;
import java.util.List;
import java.util.Locale;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/** 个人记忆只读投影器：负责按预算拼装首屏自动注入文本，以及为 {@code memory(action="list")} 提供按关键词筛选与分页。 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class PreferenceRecallProjector {
  /** 单次请求自动注入的生效记忆最大条数（超出部分由模型按需调用 memory list 检索）。 */
  static final int MAX_RECALL_ENTRIES = 100;

  /** 单次请求自动注入的生效记忆字符预算。 */
  static final int MAX_RECALL_CHARS = 12_000;

  /** 将最新生效记忆按预算投影为 {@code MEMORY.md} 文本；超预算时附带总数与按需检索提示。 */
  static String renderRecall(List<PersonalMemory> active) {
    if (active == null || active.isEmpty()) {
      return "";
    }
    StringBuilder context = new StringBuilder();
    int shown = 0;
    for (PersonalMemory memory : active) {
      if (shown >= MAX_RECALL_ENTRIES) {
        break;
      }
      String scope = memory.scope() == null ? "" : " (" + memory.scope() + ")";
      String line =
          "[" + memory.id() + " r" + memory.revision() + "]" + scope + " " + memory.content();
      if (context.length() + line.length() + 1 > MAX_RECALL_CHARS) {
        if (shown == 0) {
          context.append(line).append('\n');
          shown = 1;
        }
        break;
      }
      context.append(line).append('\n');
      shown++;
    }
    if (active.size() > shown) {
      context
          .append("（以上已展示最近 ")
          .append(shown)
          .append(" / 共 ")
          .append(active.size())
          .append(" 条个人记忆；其余较早记忆可调用 memory(action=\"list\", query=\"关键词\") 按需检索。）\n");
    }
    return context.toString().stripTrailing();
  }

  /** 按空白分词做大小写不敏感子串筛选并分页返回候选列表。 */
  static PreferenceListPage listPage(
      List<PreferenceCandidate> all, String query, int offset, int limit) {
    List<PreferenceCandidate> matched =
        StringUtils.isBlank(query) ? all : filterCandidates(all, query);
    return paginate(matched, offset, limit);
  }

  /** 对已排序的个人记忆候选列表执行边界安全的分页裁剪。 */
  static PreferenceListPage paginate(List<PreferenceCandidate> matched, int offset, int limit) {
    int safeOffset = Math.max(0, offset);
    int safeLimit = Math.clamp(limit, 1, 100);
    if (safeOffset >= matched.size()) {
      return new PreferenceListPage(matched.size(), safeOffset, List.of());
    }
    int end = Math.min(matched.size(), safeOffset + safeLimit);
    return new PreferenceListPage(
        matched.size(), safeOffset, List.copyOf(matched.subList(safeOffset, end)));
  }

  /** 按空白分词执行大小写不敏感全词子串筛选（稀疏路候选）。 */
  static List<PreferenceCandidate> filterCandidates(List<PreferenceCandidate> all, String query) {
    String normalizedQuery = PreferenceTextSanitizer.normalizeKey(query);
    if (normalizedQuery.isEmpty()) {
      return all;
    }
    String[] terms = normalizedQuery.split("\\s+");
    return all.stream().filter(candidate -> matchesAllTerms(candidate, terms)).toList();
  }

  private static boolean matchesAllTerms(PreferenceCandidate candidate, String[] terms) {
    String haystack =
        PreferenceTextSanitizer.normalizeKey(
            StringUtils.defaultString(candidate.topic())
                + " "
                + StringUtils.defaultString(candidate.scope())
                + " "
                + StringUtils.defaultString(candidate.content()));
    for (String term : terms) {
      if (!haystack.contains(term.toLowerCase(Locale.ROOT))) {
        return false;
      }
    }
    return true;
  }
}
