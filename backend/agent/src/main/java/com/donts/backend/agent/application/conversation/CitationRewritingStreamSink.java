package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.task.port.StreamSink;
import java.util.Locale;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;

/**
 * 流式输出边界短句柄展开装饰器：在增量文本流向前端 SSE 之前，实时将跨 chunk 的
 *
 * <ul>
 *   <li>{@code dontskb-material:<m|d|c><n>} 确定性替换为 {@code dontskb-material:<uuid>}；
 *   <li>{@code dontskb-ref:<o|d|c><n>} 确定性替换为 {@code dontskb-ref:output:<taskId>/<outputId>} /
 *       {@code dontskb-ref:doc:<docId>} / {@code dontskb-ref:capture:<captureId>}；
 * </ul>
 *
 * 严格跳过围栏代码块与行内反引号代码段，普通正文与非目标句柄零滞留、零延迟。
 */
public final class CitationRewritingStreamSink implements StreamSink {
  /** 小写材料引用协议前缀。 */
  private static final String MATERIAL_SCHEME = MaterialCitationCanonicalizer.MATERIAL_SCHEME;

  /** 小写行内对象引用协议前缀。 */
  private static final String REF_SCHEME = MaterialCitationCanonicalizer.REF_SCHEME;

  /** 两个协议前缀的最大长度（用于尾部残缺前缀滞留判断）。 */
  private static final int MAX_SCHEME_LENGTH =
      Math.max(MATERIAL_SCHEME.length(), REF_SCHEME.length());

  /** 短句柄数字尾部的最大滞留字符数。 */
  private static final int MAX_HANDLE_TAIL = 10;

  /** 下游实际流汇聚器。 */
  private final StreamSink delegate;

  /** 短句柄到权威材料 UUID 的实时解析器，可为空。 */
  private final Function<String, String> materialResolver;

  /** 短句柄到行内对象规范 URI 目标段的实时解析器，可为空。 */
  private final Function<String, String> inlineRefResolver;

  /** 仅在尾部出现残缺协议前缀或未闭合短句柄时使用的微小滞留缓冲。 */
  private final StringBuilder holdback = new StringBuilder();

  /** 跟踪当前是否处于三反引号/三波浪线围栏代码块内部（代码块内不做替换）。 */
  private boolean inFence;

  /** 行首检测标志，用于识别流式围栏起始与闭合。 */
  private boolean atLineStart = true;

  /** 当前行内未闭合反引号代码段的反引号数量（0 表示不在行内代码段内，换行自动重置）。 */
  private int openBacktickRun;

  /**
   * 构造仅展开材料引用的流式短句柄展开装饰器（保持向后兼容）。
   *
   * @param delegate 下游流汇聚器
   * @param materialResolver 短句柄到权威材料 UUID 的解析器
   */
  public CitationRewritingStreamSink(
      StreamSink delegate, Function<String, String> materialResolver) {
    this(delegate, materialResolver, null);
  }

  /**
   * 构造同时支持材料引用与行内对象引用的流式短句柄展开装饰器。
   *
   * @param delegate 下游流汇聚器
   * @param materialResolver 短句柄到权威材料 UUID 的解析器，可为空
   * @param inlineRefResolver 短句柄到行内对象规范 URI 目标段的解析器，可为空
   */
  public CitationRewritingStreamSink(
      StreamSink delegate,
      Function<String, String> materialResolver,
      Function<String, String> inlineRefResolver) {
    this.delegate = delegate;
    this.materialResolver = materialResolver;
    this.inlineRefResolver = inlineRefResolver;
  }

  @Override
  public synchronized void accept(String text) {
    if (StringUtils.isEmpty(text)) {
      return;
    }
    holdback.append(text);
    int safeEnd = safeEmitLength(holdback);
    if (safeEnd <= 0) {
      return;
    }
    String ready = holdback.substring(0, safeEnd);
    holdback.delete(0, safeEnd);
    emit(ready);
  }

  @Override
  public void thinking(String text) {
    delegate.thinking(text);
  }

  @Override
  public synchronized void boundary() {
    if (!holdback.isEmpty()) {
      String tail = holdback.toString();
      holdback.setLength(0);
      emit(tail);
    }
    openBacktickRun = 0;
    delegate.boundary();
  }

  private void emit(String chunk) {
    if (chunk.isEmpty()) {
      return;
    }
    String rewritten = rewriteTrackingCodeContext(chunk);
    if (!rewritten.isEmpty()) {
      delegate.accept(rewritten);
    }
  }

  private String rewriteTrackingCodeContext(String chunk) {
    if (!inFence
        && openBacktickRun == 0
        && chunk.indexOf('`') < 0
        && !chunk.contains("~~~")
        && !MaterialCitationCanonicalizer.containsCanonicalizableScheme(chunk)) {
      updateLineStart(chunk);
      return chunk;
    }
    StringBuilder out = new StringBuilder(chunk.length());
    int pos = 0;
    while (pos < chunk.length()) {
      int nl = chunk.indexOf('\n', pos);
      int lineEnd = nl < 0 ? chunk.length() : nl + 1;
      String part = chunk.substring(pos, lineEnd);
      boolean endsLine = part.endsWith("\n");
      if (atLineStart) {
        String stripped = part.stripLeading();
        if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
          inFence = !inFence;
          openBacktickRun = 0;
          out.append(part);
        } else {
          appendRewrittenPart(out, part, endsLine);
        }
      } else {
        appendRewrittenPart(out, part, endsLine);
      }
      if (endsLine) {
        openBacktickRun = 0;
      }
      atLineStart = endsLine;
      pos = lineEnd;
    }
    return out.toString();
  }

  private void appendRewrittenPart(StringBuilder out, String part, boolean endsLine) {
    if (inFence) {
      out.append(part);
      return;
    }
    int i = 0;
    int len = part.length();
    while (i < len) {
      if (openBacktickRun > 0) {
        int close = MaterialCitationCanonicalizer.findClosingBacktickRun(part, i, openBacktickRun);
        if (close < 0) {
          out.append(part, i, len);
          return;
        }
        int afterClose = close + openBacktickRun;
        out.append(part, i, afterClose);
        openBacktickRun = 0;
        i = afterClose;
        continue;
      }
      if (part.charAt(i) == '`') {
        int ticks = 0;
        while (i + ticks < len && part.charAt(i + ticks) == '`') {
          ticks++;
        }
        int close = MaterialCitationCanonicalizer.findClosingBacktickRun(part, i + ticks, ticks);
        if (close >= 0) {
          out.append(part, i, close + ticks);
          i = close + ticks;
          continue;
        }
        if (!endsLine) {
          // 当前行尚未结束：暂按进入行内代码处理，防止跨 chunk 的反引号代码被误展开。
          openBacktickRun = ticks;
          out.append(part, i, len);
          return;
        }
        out.append(part, i, i + ticks);
        i += ticks;
        continue;
      }
      int nextTick = part.indexOf('`', i);
      int segEnd = nextTick < 0 ? len : nextTick;
      out.append(
          MaterialCitationCanonicalizer.replaceSegment(
              part.substring(i, segEnd), materialResolver, inlineRefResolver));
      i = segEnd;
    }
  }

  private void updateLineStart(String chunk) {
    atLineStart = chunk.charAt(chunk.length() - 1) == '\n';
  }

  private static int safeEmitLength(CharSequence buf) {
    int len = buf.length();
    String lower = buf.toString().toLowerCase(Locale.ROOT);
    int safeEnd = len;

    // 1. 若尾部是尚未闭合的 dontskb-material:<m|d|c><digits> 或 dontskb-ref:<o|d|c><digits>，暂存至出现分隔符。
    int lastMaterial = lower.lastIndexOf(MATERIAL_SCHEME);
    if (lastMaterial >= 0) {
      int after = lastMaterial + MATERIAL_SCHEME.length();
      if (len - after <= MAX_HANDLE_TAIL && isIncompleteMaterialHandle(lower, after, len)) {
        safeEnd = Math.min(safeEnd, lastMaterial);
      }
    }
    int lastRef = lower.lastIndexOf(REF_SCHEME);
    if (lastRef >= 0) {
      int after = lastRef + REF_SCHEME.length();
      if (len - after <= MAX_HANDLE_TAIL && isIncompleteRefHandle(lower, after, len)) {
        safeEnd = Math.min(safeEnd, lastRef);
      }
    }

    // 2. 若 safeEnd 末尾恰好命中任一协议的部分前缀，则回退等待下一片段；同时防止在短句柄后切出标识符字符。
    int maxPrefix = Math.min(MAX_SCHEME_LENGTH - 1, safeEnd);
    for (int k = maxPrefix; k >= 1; k--) {
      if (matchesAnySchemePrefix(lower, safeEnd - k, k)) {
        int candidate = safeEnd - k;
        int guarded = guardSplitAfterHandle(lower, candidate, lastMaterial, lastRef);
        return Math.min(candidate, guarded);
      }
    }
    return safeEnd;
  }

  private static boolean matchesAnySchemePrefix(String lower, int offset, int length) {
    return (length < MATERIAL_SCHEME.length()
            && lower.regionMatches(offset, MATERIAL_SCHEME, 0, length))
        || (length < REF_SCHEME.length() && lower.regionMatches(offset, REF_SCHEME, 0, length));
  }

  private static int guardSplitAfterHandle(
      String lower, int candidate, int lastMaterial, int lastRef) {
    int guarded = candidate;
    if (lastMaterial >= 0) {
      int after = lastMaterial + MATERIAL_SCHEME.length();
      if (candidate > after
          && candidate - after <= MAX_HANDLE_TAIL
          && isIncompleteMaterialHandle(lower, after, candidate)) {
        guarded = Math.min(guarded, lastMaterial);
      }
    }
    if (lastRef >= 0) {
      int after = lastRef + REF_SCHEME.length();
      if (candidate > after
          && candidate - after <= MAX_HANDLE_TAIL
          && isIncompleteRefHandle(lower, after, candidate)) {
        guarded = Math.min(guarded, lastRef);
      }
    }
    return guarded;
  }

  private static boolean isIncompleteMaterialHandle(String lower, int start, int end) {
    if (start == end) {
      return true;
    }
    char prefix = lower.charAt(start);
    if (prefix != 'm' && prefix != 'd' && prefix != 'c') {
      return false;
    }
    return allDigits(lower, start + 1, end);
  }

  private static boolean isIncompleteRefHandle(String lower, int start, int end) {
    if (start == end) {
      return true;
    }
    char prefix = lower.charAt(start);
    if (prefix != 'o' && prefix != 'd' && prefix != 'c') {
      return false;
    }
    return allDigits(lower, start + 1, end);
  }

  private static boolean allDigits(String text, int start, int end) {
    for (int i = start; i < end; i++) {
      char c = text.charAt(i);
      if (c < '0' || c > '9') {
        return false;
      }
    }
    return true;
  }
}
