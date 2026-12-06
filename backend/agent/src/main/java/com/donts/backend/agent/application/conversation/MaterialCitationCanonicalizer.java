package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 服务端材料引用边界规范化器：将模型输出的可引用会话短句柄（{@code dontskb-material:m<n>} / {@code d<n>} /
 * {@code c<n>}）确定性展开为权威材料 UUID（{@code dontskb-material:<uuid>}），同时跳过围栏代码块与行内代码段。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class MaterialCitationCanonicalizer {
  /** 材料引用协议前缀。 */
  public static final String MATERIAL_SCHEME = "dontskb-material:";

  /** 冻结材料短句柄正则（不区分大小写，仅匹配 {@code m<n>}）。 */
  public static final Pattern MATERIAL_SHORT_HANDLE = Pattern.compile("(?i)m[0-9]+");

  /** 会话级可引用知识短句柄正则（不区分大小写，覆盖 {@code m<n>}/{@code d<n>}/{@code c<n>}）。 */
  public static final Pattern SHORT_HANDLE = Pattern.compile("(?i)[mdc][0-9]+");

  /** 全部 6 类会话工作对象短句柄正则（不区分大小写，覆盖 {@code m/d/c/o/p/t}）。 */
  public static final Pattern WORK_REF_HANDLE = Pattern.compile("(?i)[mdcopt][0-9]+");

  /** 不可作为材料链接引用的工作对象短句柄正则（不区分大小写，覆盖 {@code o/p/t}）。 */
  public static final Pattern NON_CITABLE_HANDLE = Pattern.compile("(?i)[opt][0-9]+");

  /** 非代码区中的可引用短句柄材料链接模式：匹配 {@code dontskb-material:<m|d|c><n>} 且后接非标识字符。 */
  private static final Pattern SHORT_MATERIAL_LINK =
      Pattern.compile("(?i)(dontskb-material:)([mdc][0-9]+)(?![0-9a-zA-Z_-])");

  /** 围栏代码块起始行模式（3 个及以上反引号或波浪线）。 */
  private static final Pattern FENCE_OPEN =
      Pattern.compile("^\\s*(`{3,}|~{3,})\\s*([^\\s`~]*)\\s*$");

  /**
   * 构造支持运行期内动态刷新的会话材料短句柄解析器。
   *
   * <p>命中本地缓存直接返回；遇到新短句柄（如本轮刚由 {@code web_search}/{@code web_fetch} 冻结的材料）时按需刷新一次会话索引。
   *
   * @param conversations 会话存储端口，可为空
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 短句柄（如 {@code m1}）到权威材料 UUID 的解析函数
   */
  public static Function<String, String> liveResolver(
      ConversationStore conversations, String ownerId, String conversationId) {
    if (conversations == null
        || StringUtils.isBlank(ownerId)
        || StringUtils.isBlank(conversationId)) {
      return handle -> null;
    }
    Map<String, String> cache = new ConcurrentHashMap<>();
    cache.putAll(conversations.findMaterialHandleMap(ownerId, conversationId));
    return handle -> {
      if (handle == null || !MATERIAL_SHORT_HANDLE.matcher(handle).matches()) {
        return null;
      }
      String key = handle.toLowerCase(Locale.ROOT);
      String cached = cache.get(key);
      if (cached != null) {
        return cached;
      }
      Map<String, String> refreshed = conversations.findMaterialHandleMap(ownerId, conversationId);
      if (refreshed != null && !refreshed.isEmpty()) {
        cache.putAll(refreshed);
      }
      return cache.get(key);
    };
  }

  /**
   * 规范化完整 Markdown 正文中的短句柄材料引用，严格跳过围栏代码块与行内反引号代码段。
   *
   * @param markdown 原始 Markdown 文本
   * @param handleToMaterialId 短句柄到权威材料 UUID 的解析函数
   * @return 规范化后的 Markdown 文本
   */
  public static String canonicalizeMarkdown(
      String markdown, Function<String, String> handleToMaterialId) {
    if (StringUtils.isEmpty(markdown)
        || handleToMaterialId == null
        || !StringUtils.containsIgnoreCase(markdown, MATERIAL_SCHEME)) {
      return markdown;
    }
    String normalized = markdown.replace("\r\n", "\n").replace('\r', '\n');
    String[] lines = normalized.split("\n", -1);
    StringBuilder out = new StringBuilder(markdown.length());
    String activeFence = null;
    for (int i = 0; i < lines.length; i++) {
      String line = lines[i];
      if (activeFence == null) {
        Matcher open = FENCE_OPEN.matcher(line);
        if (open.matches()) {
          activeFence = open.group(1);
          out.append(line);
        } else {
          out.append(canonicalizeLine(line, handleToMaterialId));
        }
      } else {
        out.append(line);
        if (isFenceClose(line, activeFence)) {
          activeFence = null;
        }
      }
      if (i + 1 < lines.length) {
        out.append('\n');
      }
    }
    return out.toString();
  }

  /**
   * 规范化单行或流式非代码片段中的短句柄材料引用，跳过成对反引号内的行内代码。
   *
   * @param text 待处理片段
   * @param handleToMaterialId 短句柄到权威材料 UUID 的解析函数
   * @return 展开后的文本片段
   */
  public static String canonicalizeLine(String text, Function<String, String> handleToMaterialId) {
    if (StringUtils.isEmpty(text)
        || handleToMaterialId == null
        || !StringUtils.containsIgnoreCase(text, MATERIAL_SCHEME)) {
      return text;
    }
    StringBuilder result = new StringBuilder(text.length());
    int i = 0;
    int len = text.length();
    while (i < len) {
      if (text.charAt(i) == '`') {
        int ticks = 0;
        while (i + ticks < len && text.charAt(i + ticks) == '`') {
          ticks++;
        }
        int close = findClosingBacktickRun(text, i + ticks, ticks);
        if (close >= 0) {
          result.append(text, i, close + ticks);
          i = close + ticks;
          continue;
        }
        result.append(text, i, i + ticks);
        i += ticks;
        continue;
      }
      int nextTick = text.indexOf('`', i);
      int segEnd = nextTick < 0 ? len : nextTick;
      result.append(replaceSegment(text.substring(i, segEnd), handleToMaterialId));
      i = segEnd;
    }
    return result.toString();
  }

  private static String replaceSegment(String chunk, Function<String, String> handleToMaterialId) {
    Matcher matcher = SHORT_MATERIAL_LINK.matcher(chunk);
    if (!matcher.find()) {
      return chunk;
    }
    StringBuilder sb = new StringBuilder(chunk.length() + 64);
    do {
      String handle = matcher.group(2).toLowerCase(Locale.ROOT);
      String materialId = handleToMaterialId.apply(handle);
      String replacement =
          StringUtils.isNotBlank(materialId) ? matcher.group(1) + materialId : matcher.group(0);
      matcher.appendReplacement(sb, Matcher.quoteReplacement(replacement));
    } while (matcher.find());
    matcher.appendTail(sb);
    return sb.toString();
  }

  private static int findClosingBacktickRun(String line, int from, int ticks) {
    int len = line.length();
    int pos = from;
    while (pos < len) {
      int tickStart = line.indexOf('`', pos);
      if (tickStart < 0) {
        return -1;
      }
      int runLen = 0;
      while (tickStart + runLen < len && line.charAt(tickStart + runLen) == '`') {
        runLen++;
      }
      if (runLen == ticks) {
        return tickStart;
      }
      pos = tickStart + runLen;
    }
    return -1;
  }

  private static boolean isFenceClose(String line, String openDelim) {
    String trimmed = line.strip();
    char fenceChar = openDelim.charAt(0);
    if (trimmed.length() < openDelim.length()) {
      return false;
    }
    for (int i = 0; i < trimmed.length(); i++) {
      if (trimmed.charAt(i) != fenceChar) {
        return false;
      }
    }
    return true;
  }
}
