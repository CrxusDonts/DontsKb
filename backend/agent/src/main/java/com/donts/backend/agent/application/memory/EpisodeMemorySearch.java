package com.donts.backend.agent.application.memory;

import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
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

@Service
@RequiredArgsConstructor
public class EpisodeMemorySearch {
  /** 查询可包含的 Unicode 码点数。 */
  private static final int MAX_QUERY_LENGTH = 256;

  /** 单次传给持久层的去重词项预算。 */
  private static final int MAX_TERMS = 40;

  /** 中文连续片段与其他字母数字词项的边界。 */
  private static final Pattern WORDS =
      Pattern.compile("\\p{IsHan}+|[\\p{L}\\p{N}&&[^\\p{IsHan}]]+");

  /** 从自然语言问句中忽略的常用连接词和历史提问短语。 */
  private static final Set<String> STOP_WORDS =
      Set.of(
          "a", "an", "about", "and", "are", "can", "did", "do", "for", "how", "i", "in", "is", "me",
          "of", "on", "please", "the", "to", "was", "we", "what", "when", "where", "which", "who",
          "you", "以前", "之前", "上次", "上回", "曾经", "之前的", "以前的", "我们", "请问", "怎么", "什么", "哪些", "那个",
          "这个", "一下", "找回", "记得", "过的", "做的");

  /** 在持久层校验账号、开关和来源归属后执行相关性查询。 */
  private final EpisodeMemoryStore store;

  /** Owner and current conversation come from the server execution context. */
  public List<EpisodeMemoryHit> search(UUID ownerId, UUID conversationId, String query) {
    if (query == null
        || query.isBlank()
        || query.codePointCount(0, query.length()) > MAX_QUERY_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    Set<String> terms = new LinkedHashSet<>();
    Matcher words = WORDS.matcher(query.toLowerCase(Locale.ROOT));
    while (words.find()) {
      String word = words.group();
      if (STOP_WORDS.contains(word)) {
        continue;
      }
      terms.add(word);
      if (Character.UnicodeScript.of(word.codePointAt(0)) == Character.UnicodeScript.HAN) {
        addHanPairs(word, terms);
      }
      if (terms.size() >= MAX_TERMS) {
        break;
      }
    }
    if (terms.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return store.search(ownerId, conversationId, terms.stream().limit(MAX_TERMS).toList());
  }

  private static void addHanPairs(String word, Set<String> terms) {
    int[] chars = word.codePoints().toArray();
    for (int i = 0; i + 1 < chars.length && terms.size() < MAX_TERMS; i++) {
      String pair = new String(chars, i, 2);
      if (!STOP_WORDS.contains(pair)) {
        terms.add(pair);
      }
    }
  }
}
