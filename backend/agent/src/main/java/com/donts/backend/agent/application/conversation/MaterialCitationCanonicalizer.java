package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 服务端材料与行内对象引用边界规范化器：
 *
 * <ul>
 *   <li>将模型输出的可引用材料短句柄（{@code dontskb-material:m<n>} / {@code d<n>} / {@code c<n>}）确定性展开为权威材料
 *       UUID（{@code dontskb-material:<uuid>}）；
 *   <li>将模型输出的行内对象短句柄（{@code dontskb-ref:o<n>} / {@code d<n>} / {@code c<n>}）确定性展开为稳定规范
 *       URI（{@code dontskb-ref:output:<taskId>/<outputId>}、{@code dontskb-ref:doc:<docId>}、{@code
 *       dontskb-ref:capture:<captureId>}）；
 *   <li>严格跳过围栏代码块与行内反引号代码段，且绝不为未登记、归属不合法或非目标类型的句柄伪造展开。
 * </ul>
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class MaterialCitationCanonicalizer {
  /** 材料引用协议前缀。 */
  public static final String MATERIAL_SCHEME = "dontskb-material:";

  /** 行内工作对象引用协议前缀。 */
  public static final String REF_SCHEME = "dontskb-ref:";

  /** 冻结材料短句柄正则（不区分大小写，仅匹配 {@code m<n>}）。 */
  public static final Pattern MATERIAL_SHORT_HANDLE = Pattern.compile("(?i)m[0-9]+");

  /** 会话级可引用知识短句柄正则（不区分大小写，覆盖 {@code m<n>}/{@code d<n>}/{@code c<n>}）。 */
  public static final Pattern SHORT_HANDLE = Pattern.compile("(?i)[mdc][0-9]+");

  /** 会话级可展开行内对象引用短句柄正则（不区分大小写，覆盖 {@code o<n>}/{@code d<n>}/{@code c<n>}）。 */
  public static final Pattern INLINE_REF_HANDLE = Pattern.compile("(?i)[odc][0-9]+");

  /** 全部 6 类会话工作对象短句柄正则（不区分大小写，覆盖 {@code m/d/c/o/p/t}）。 */
  public static final Pattern WORK_REF_HANDLE = Pattern.compile("(?i)[mdcopt][0-9]+");

  /** 不可作为材料链接引用的工作对象短句柄正则（不区分大小写，覆盖 {@code o/p/t}）。 */
  public static final Pattern NON_CITABLE_HANDLE = Pattern.compile("(?i)[opt][0-9]+");

  /** 非代码区中的可引用短句柄材料链接模式：匹配 {@code dontskb-material:<m|d|c><n>} 且后接非标识字符。 */
  private static final Pattern SHORT_MATERIAL_LINK =
      Pattern.compile("(?i)(dontskb-material:)([mdc][0-9]+)(?![0-9a-zA-Z_-])");

  /** 非代码区中的行内对象短句柄链接模式：匹配 {@code dontskb-ref:<o|d|c><n>} 且后接非标识/路径字符。 */
  private static final Pattern SHORT_REF_LINK =
      Pattern.compile("(?i)(dontskb-ref:)([odc][0-9]+)(?![0-9a-zA-Z_:/-])");

  /** 围栏代码块起始行模式（3 个及以上反引号或波浪线）。 */
  private static final Pattern FENCE_OPEN =
      Pattern.compile("^\\s*(`{3,}|~{3,})\\s*([^\\s`~]*)\\s*$");

  /**
   * 判断文本是否包含任一需要服务端边界规范化的协议前缀。
   *
   * @param text 待检测文本
   * @return 包含 {@code dontskb-material:} 或 {@code dontskb-ref:}（不区分大小写）时返回 {@code true}
   */
  public static boolean containsCanonicalizableScheme(String text) {
    return StringUtils.containsIgnoreCase(text, MATERIAL_SCHEME)
        || StringUtils.containsIgnoreCase(text, REF_SCHEME);
  }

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
   * 构造支持运行期内实时查询会话索引与工作集快照的行内对象短句柄解析器。
   *
   * <p>仅展开经过本会话归属核验的 {@code o<n>}/{@code d<n>}/{@code c<n>}；未命中结果不缓存，确保本轮刚通过 {@code
   * publish_output}/{@code write_doc}/{@code capture} 新登记的句柄可立即实时命中。
   *
   * @param conversations 会话存储端口，可为空
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param visibleRefs 当前任务冻结的可见工作引用列表，可为空
   * @return 短句柄到规范 URI 目标段（不含 {@code dontskb-ref:} 前缀）的解析函数
   */
  public static Function<String, String> liveInlineRefResolver(
      ConversationStore conversations,
      String ownerId,
      String conversationId,
      List<VisibleWorkRef> visibleRefs) {
    if (StringUtils.isBlank(ownerId) || StringUtils.isBlank(conversationId)) {
      return handle -> null;
    }
    List<VisibleWorkRef> safeVisible = visibleRefs == null ? List.of() : List.copyOf(visibleRefs);
    Map<String, String> cache = new ConcurrentHashMap<>();
    return rawHandle -> {
      if (StringUtils.isBlank(rawHandle)) {
        return null;
      }
      String key = rawHandle.strip().toLowerCase(Locale.ROOT);
      Optional<WorkRefType> refType = WorkRefType.fromHandle(key);
      if (refType.isEmpty() || !refType.get().isLinkableAsInlineRef()) {
        return null;
      }
      String cached = cache.get(key);
      if (cached != null) {
        return cached;
      }
      WorkRef found = lookupWorkRef(conversations, ownerId, conversationId, safeVisible, key);
      String target = canonicalInlineRefTarget(refType.get(), found);
      if (StringUtils.isNotBlank(target)) {
        cache.put(key, target);
      }
      return target;
    };
  }

  /**
   * 将经过归属核验的强类型工作引用转换为 {@code dontskb-ref:} 协议的稳定目标段（不含协议前缀）。
   *
   * @param expectedType 由短句柄前缀解析出的期望对象类型
   * @param ref 会话工作集或引用索引中查得的强类型工作引用
   * @return 规范目标段（{@code output:<taskId>/<outputId>} / {@code doc:<documentId>} / {@code
   *     capture:<captureId>}），不合法或类型不匹配时返回 {@code null}
   */
  public static String canonicalInlineRefTarget(WorkRefType expectedType, WorkRef ref) {
    if (expectedType == null || ref == null || !expectedType.isLinkableAsInlineRef()) {
      return null;
    }
    return switch (expectedType) {
      case OUTPUT ->
          ref instanceof OutputRef out
              ? "output:" + out.sourceTaskId() + "/" + out.outputId()
              : null;
      case DOCUMENT -> ref instanceof DocumentRef doc ? "doc:" + doc.documentId() : null;
      case CAPTURE -> ref instanceof CaptureRef cap ? "capture:" + cap.captureId() : null;
      case MATERIAL, PROPOSAL, TASK -> null;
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
    return canonicalizeMarkdown(markdown, handleToMaterialId, null);
  }

  /**
   * 规范化完整 Markdown 正文中的材料引用（{@code dontskb-material:}）与行内对象引用（{@code dontskb-ref:}），
   * 严格跳过围栏代码块与行内反引号代码段。
   *
   * @param markdown 原始 Markdown 文本
   * @param handleToMaterialId 短句柄到权威材料 UUID 的解析函数，可为空
   * @param handleToInlineRefTarget 短句柄到行内对象规范 URI 目标段的解析函数，可为空
   * @return 规范化后的 Markdown 文本
   */
  public static String canonicalizeMarkdown(
      String markdown,
      Function<String, String> handleToMaterialId,
      Function<String, String> handleToInlineRefTarget) {
    if (StringUtils.isEmpty(markdown)
        || (handleToMaterialId == null && handleToInlineRefTarget == null)
        || !containsCanonicalizableScheme(markdown)) {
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
          out.append(canonicalizeLine(line, handleToMaterialId, handleToInlineRefTarget));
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
    return canonicalizeLine(text, handleToMaterialId, null);
  }

  /**
   * 规范化单行或流式非代码片段中的短句柄材料引用与行内对象引用，跳过成对反引号内的行内代码。
   *
   * @param text 待处理片段
   * @param handleToMaterialId 短句柄到权威材料 UUID 的解析函数，可为空
   * @param handleToInlineRefTarget 短句柄到行内对象规范 URI 目标段的解析函数，可为空
   * @return 展开后的文本片段
   */
  public static String canonicalizeLine(
      String text,
      Function<String, String> handleToMaterialId,
      Function<String, String> handleToInlineRefTarget) {
    if (StringUtils.isEmpty(text)
        || (handleToMaterialId == null && handleToInlineRefTarget == null)
        || !containsCanonicalizableScheme(text)) {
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
      result.append(
          replaceSegment(text.substring(i, segEnd), handleToMaterialId, handleToInlineRefTarget));
      i = segEnd;
    }
    return result.toString();
  }

  static String replaceSegment(
      String chunk,
      Function<String, String> handleToMaterialId,
      Function<String, String> handleToInlineRefTarget) {
    String current = chunk;
    if (handleToMaterialId != null && StringUtils.containsIgnoreCase(current, MATERIAL_SCHEME)) {
      current = replaceMaterialLinks(current, handleToMaterialId);
    }
    if (handleToInlineRefTarget != null && StringUtils.containsIgnoreCase(current, REF_SCHEME)) {
      current = replaceInlineRefLinks(current, handleToInlineRefTarget);
    }
    return current;
  }

  static int findClosingBacktickRun(String line, int from, int ticks) {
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

  private static String replaceMaterialLinks(
      String chunk, Function<String, String> handleToMaterialId) {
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

  private static String replaceInlineRefLinks(
      String chunk, Function<String, String> handleToInlineRefTarget) {
    Matcher matcher = SHORT_REF_LINK.matcher(chunk);
    if (!matcher.find()) {
      return chunk;
    }
    StringBuilder sb = new StringBuilder(chunk.length() + 64);
    do {
      String handle = matcher.group(2).toLowerCase(Locale.ROOT);
      String target = handleToInlineRefTarget.apply(handle);
      String replacement = StringUtils.isNotBlank(target) ? REF_SCHEME + target : matcher.group(0);
      matcher.appendReplacement(sb, Matcher.quoteReplacement(replacement));
    } while (matcher.find());
    matcher.appendTail(sb);
    return sb.toString();
  }

  private static WorkRef lookupWorkRef(
      ConversationStore conversations,
      String ownerId,
      String conversationId,
      List<VisibleWorkRef> visibleRefs,
      String key) {
    if (conversations != null) {
      Optional<IndexedWorkRef> indexed =
          conversations.findReferenceByHandle(ownerId, conversationId, key);
      if (indexed.isPresent() && indexed.get().summary() != null) {
        return indexed.get().summary().ref();
      }
    }
    for (VisibleWorkRef visible : visibleRefs) {
      if (visible != null
          && StringUtils.isNotBlank(visible.handle())
          && key.equals(visible.handle().strip().toLowerCase(Locale.ROOT))) {
        return visible.ref();
      }
    }
    return null;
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
