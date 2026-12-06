package com.donts.backend.agent.application.memory;

import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.EpisodeSearchQuery;
import com.donts.backend.agent.application.memory.port.EpisodeMemoryStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/** 跨会话情景记忆检索服务：执行无硬编码停用词的纯结构分词，并委托持久层执行混合检索或近况浏览。 */
@Service
@RequiredArgsConstructor
public class EpisodeMemorySearch {
  /** 单条查询允许包含的最大 Unicode 码点数。 */
  public static final int MAX_QUERY_LENGTH = 256;

  /** 单次召回允许合并的最大查询条数。 */
  public static final int MAX_QUERIES = 4;

  /** 近况时间窗口最小天数。 */
  public static final int MIN_RECENT_DAYS = 1;

  /** 近况时间窗口最大天数。 */
  public static final int MAX_RECENT_DAYS = 365;

  /** 单次传给持久层的去重稀疏词项总预算。 */
  private static final int MAX_TERMS = 40;

  /** 中文连续片段与其他字母数字词项的边界。 */
  private static final Pattern WORDS =
      Pattern.compile("\\p{IsHan}+|[\\p{L}\\p{N}&&[^\\p{IsHan}]]+");

  /** 2 字符拉丁/ASCII 字母数字短词（走词边界正则匹配，避免长词子串误命中且无正则元字符）。 */
  private static final Pattern TWO_CHAR_LATIN_ALNUM = Pattern.compile("^[\\p{IsLatin}0-9]{2}$");

  /** 在持久层校验账号、开关和来源归属后执行混合检索。 */
  private final EpisodeMemoryStore store;

  /** 使用单条自然语言查询执行跨会话情景记忆检索（兼容旧调用方）。 */
  public List<EpisodeMemoryHit> search(UUID ownerId, UUID conversationId, String query) {
    if (query == null || query.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return search(ownerId, conversationId, List.of(query), null);
  }

  /**
   * 执行多查询混合检索或纯时间窗口近况浏览；账号与当前会话标识必须来自服务端执行上下文。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 当前会话标识
   * @param queries 0..4 条检索词（可为空，但须与 {@code recentDays} 至少提供其一）
   * @param recentDays 可选时间窗口天数（1..365）
   * @return 最多 8 条跨会话情景命中结果
   */
  public List<EpisodeMemoryHit> search(
      UUID ownerId, UUID conversationId, List<String> queries, Integer recentDays) {
    if (ownerId == null || conversationId == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (recentDays != null && (recentDays < MIN_RECENT_DAYS || recentDays > MAX_RECENT_DAYS)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<String> cleanQueries = normalizeQueries(queries);
    if (cleanQueries.isEmpty() && recentDays == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    EpisodeSearchQuery request = buildQuery(cleanQueries, recentDays);
    return store.search(ownerId, conversationId, request);
  }

  private static List<String> normalizeQueries(List<String> queries) {
    if (queries == null || queries.isEmpty()) {
      return List.of();
    }
    Set<String> deduplicated = new LinkedHashSet<>();
    for (String raw : queries) {
      if (raw == null || raw.isBlank() || raw.codePointCount(0, raw.length()) > MAX_QUERY_LENGTH) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      deduplicated.add(raw.strip());
      if (deduplicated.size() > MAX_QUERIES) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return List.copyOf(deduplicated);
  }

  private static EpisodeSearchQuery buildQuery(List<String> cleanQueries, Integer recentDays) {
    Set<String> substringTerms = new LinkedHashSet<>();
    Set<String> exactWordTerms = new LinkedHashSet<>();
    for (String query : cleanQueries) {
      extractTerms(query, substringTerms, exactWordTerms);
      if (substringTerms.size() + exactWordTerms.size() >= MAX_TERMS) {
        break;
      }
    }
    return new EpisodeSearchQuery(
        cleanQueries, List.copyOf(substringTerms), List.copyOf(exactWordTerms), recentDays);
  }

  private static void extractTerms(
      String query, Set<String> substringTerms, Set<String> exactWordTerms) {
    Matcher words = WORDS.matcher(query.toLowerCase(Locale.ROOT));
    while (words.find() && substringTerms.size() + exactWordTerms.size() < MAX_TERMS) {
      String word = words.group();
      int length = word.codePointCount(0, word.length());
      if (Character.UnicodeScript.of(word.codePointAt(0)) == Character.UnicodeScript.HAN) {
        if (length >= 2) {
          substringTerms.add(word);
          if (length > 2) {
            addHanPairs(word, substringTerms, exactWordTerms);
          }
        }
        continue;
      }
      if (length <= 1) {
        continue;
      }
      if (length == 2 && TWO_CHAR_LATIN_ALNUM.matcher(word).matches()) {
        exactWordTerms.add(word);
      } else {
        substringTerms.add(word);
      }
    }
  }

  private static void addHanPairs(
      String word, Set<String> substringTerms, Set<String> exactWordTerms) {
    int[] chars = word.codePoints().toArray();
    for (int i = 0;
        i + 1 < chars.length && substringTerms.size() + exactWordTerms.size() < MAX_TERMS;
        i++) {
      substringTerms.add(new String(chars, i, 2));
    }
  }
}
