package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.task.port.StreamSink;
import java.util.Locale;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;

/**
 * 流式输出边界短句柄展开装饰器：在增量文本流向前端 SSE 之前，实时将跨 chunk 的 {@code dontskb-material:<m|d|c><n>}
 * 确定性替换为 {@code dontskb-material:<uuid>}，普通正文与非材料句柄（如 {@code o1}/{@code p1}/{@code t1}）零滞留、零延迟。
 */
public final class CitationRewritingStreamSink implements StreamSink {
  /** 小写材料引用协议前缀。 */
  private static final String SCHEME = MaterialCitationCanonicalizer.MATERIAL_SCHEME;

  /** 短句柄数字尾部的最大滞留字符数。 */
  private static final int MAX_HANDLE_TAIL = 10;

  /** 下游实际流汇聚器。 */
  private final StreamSink delegate;

  /** 短句柄到权威材料 UUID 的实时解析器。 */
  private final Function<String, String> resolver;

  /** 仅在尾部出现残缺协议前缀或未闭合短句柄时使用的微小滞留缓冲。 */
  private final StringBuilder holdback = new StringBuilder();

  /** 跟踪当前是否处于三反引号/三波浪线围栏代码块内部（代码块内不做替换）。 */
  private boolean inFence;

  /** 行首检测标志，用于识别流式围栏起始与闭合。 */
  private boolean atLineStart = true;

  /**
   * 构造流式短句柄展开装饰器。
   *
   * @param delegate 下游流汇聚器
   * @param resolver 短句柄到权威材料 UUID 的解析器
   */
  public CitationRewritingStreamSink(StreamSink delegate, Function<String, String> resolver) {
    this.delegate = delegate;
    this.resolver = resolver;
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
    delegate.boundary();
  }

  private void emit(String chunk) {
    if (chunk.isEmpty()) {
      return;
    }
    String rewritten = rewriteTrackingFences(chunk);
    if (!rewritten.isEmpty()) {
      delegate.accept(rewritten);
    }
  }

  private String rewriteTrackingFences(String chunk) {
    if (!inFence
        && !chunk.contains("```")
        && !chunk.contains("~~~")
        && !StringUtils.containsIgnoreCase(chunk, SCHEME)) {
      updateLineStart(chunk);
      return chunk;
    }
    StringBuilder out = new StringBuilder(chunk.length());
    int pos = 0;
    while (pos < chunk.length()) {
      int nl = chunk.indexOf('\n', pos);
      int lineEnd = nl < 0 ? chunk.length() : nl + 1;
      String part = chunk.substring(pos, lineEnd);
      if (atLineStart) {
        String stripped = part.stripLeading();
        if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
          inFence = !inFence;
          out.append(part);
        } else {
          out.append(
              inFence ? part : MaterialCitationCanonicalizer.canonicalizeLine(part, resolver));
        }
      } else {
        out.append(inFence ? part : MaterialCitationCanonicalizer.canonicalizeLine(part, resolver));
      }
      atLineStart = part.endsWith("\n");
      pos = lineEnd;
    }
    return out.toString();
  }

  private void updateLineStart(String chunk) {
    atLineStart = chunk.charAt(chunk.length() - 1) == '\n';
  }

  private static int safeEmitLength(CharSequence buf) {
    int len = buf.length();
    String lower = buf.toString().toLowerCase(Locale.ROOT);
    int safeEnd = len;

    // 1. 若尾部是尚未闭合的 dontskb-material:<m|d|c><digits>，暂存至出现分隔符为止。
    int lastScheme = lower.lastIndexOf(SCHEME);
    if (lastScheme >= 0) {
      int afterScheme = lastScheme + SCHEME.length();
      int tailLen = len - afterScheme;
      if (tailLen <= MAX_HANDLE_TAIL && isIncompleteShortHandle(lower, afterScheme, len)) {
        safeEnd = lastScheme;
      }
    }

    // 2. 若 safeEnd 末尾恰好命中 dontskb-material: 的部分前缀，则回退该前缀长度等待下一片段。
    int maxPrefix = Math.min(SCHEME.length() - 1, safeEnd);
    for (int k = maxPrefix; k >= 1; k--) {
      if (lower.regionMatches(safeEnd - k, SCHEME, 0, k)) {
        return safeEnd - k;
      }
    }
    return safeEnd;
  }

  private static boolean isIncompleteShortHandle(String lower, int start, int end) {
    if (start == end) {
      return true;
    }
    char prefix = lower.charAt(start);
    if (prefix != 'm' && prefix != 'd' && prefix != 'c') {
      return false;
    }
    for (int i = start + 1; i < end; i++) {
      char c = lower.charAt(i);
      if (c < '0' || c > '9') {
        return false;
      }
    }
    return true;
  }
}
