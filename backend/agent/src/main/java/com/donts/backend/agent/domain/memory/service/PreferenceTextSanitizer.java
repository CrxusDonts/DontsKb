package com.donts.backend.agent.domain.memory.service;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 个人记忆纯结构清洗与规范化：仅剥离外部引用块/代码块/HTML、过滤含凭据行并执行 Unicode 键规范化，不维护任何自然语言意图词表。
 */
public final class PreferenceTextSanitizer {
  /** 送往后台语义分析的清洗后最大字符数。 */
  public static final int MAX_REVIEW_CHARS = 8_192;

  /** 超长消息保留首尾各段的长度，确保长粘贴文本前后的用户要求都能被后台模型看到。 */
  private static final int EDGE_KEEP_CHARS = 4_000;

  /** 单条输入防呆上限，避免极端大消息消耗正则匹配。 */
  private static final int MAX_INPUT_CHARS = 65_536;

  /** 保守屏蔽带 HTML 标签与注释的外部文本块（使用非贪婪匹配避免吞掉闭合标签后的用户正文）。 */
  private static final Pattern HTML_BLOCK =
      Pattern.compile(
          "(?is)<!--.*?(?:-->|\\z)|<([a-z][a-z0-9:-]*)\\b[^<>]*>(?:.*?</\\1\\s*>|.*?\\z)");

  /** Markdown 围栏起止行。 */
  private static final Pattern FENCE = Pattern.compile("^(`{3,}|~{3,})(.*)$");

  private PreferenceTextSanitizer() {}

  /**
   * 规范化主题、范围或去重文本键（NFKC + 小写 + 空白折叠），用于确定性去重。
   *
   * @param value 原始文本
   * @return 规范化文本；为空时返回空串
   */
  public static String normalizeKey(String value) {
    if (value == null || value.isBlank()) {
      return "";
    }
    return Normalizer.normalize(value.strip(), Normalizer.Form.NFKC)
        .toLowerCase(Locale.ROOT)
        .replaceAll("\\s+", " ");
  }

  /**
   * 去除尾部句末标点并规范空白，用于检测与既有记忆实质相同的文本。
   *
   * @param value 规则正文
   * @return 规范化后的正文
   */
  public static String normalizeContent(String value) {
    if (value == null || value.isBlank()) {
      return "";
    }
    return value.strip().replaceFirst("[。！!；;.]+$", "").stripTrailing();
  }

  /**
   * 为后台语义回顾做纯结构清理：剥离 HTML、Markdown 引用块与代码块，剔除含凭据行，并在超长时保留首尾。
   *
   * @param message 用户原始消息
   * @return 清洗后的待分析文本；无可分析内容时返回空串
   */
  public static String forReview(String message) {
    if (message == null || message.isBlank()) {
      return "";
    }
    String bounded =
        message.length() > MAX_INPUT_CHARS
            ? message.substring(0, MAX_INPUT_CHARS / 2)
                + "\n...\n"
                + message.substring(message.length() - MAX_INPUT_CHARS / 2)
            : message;
    String stripped = stripExternalBlocks(bounded);
    StringBuilder clean = new StringBuilder(stripped.length());
    for (String line : stripped.split("\\R", -1)) {
      String trimmed = line.strip();
      if (trimmed.isEmpty() || !PersonalMemoryPolicy.isSafeText(trimmed)) {
        continue;
      }
      if (!clean.isEmpty()) {
        clean.append('\n');
      }
      clean.append(trimmed);
    }
    String result = clean.toString();
    if (result.length() <= MAX_REVIEW_CHARS) {
      return result;
    }
    return result.substring(0, EDGE_KEEP_CHARS)
        + "\n...\n"
        + result.substring(result.length() - EDGE_KEEP_CHARS);
  }

  private static String stripExternalBlocks(String message) {
    String plain = HTML_BLOCK.matcher(message).replaceAll("\n");
    StringBuilder result = new StringBuilder(plain.length());
    String fence = null;
    for (String line : plain.split("\\R", -1)) {
      String text = line.stripLeading();
      Matcher fenceMatch = FENCE.matcher(text);
      if (fence != null) {
        if (fenceMatch.matches()
            && fenceMatch.group(1).startsWith(fence)
            && fenceMatch.group(2).isBlank()) {
          fence = null;
        }
      } else if (fenceMatch.matches()) {
        fence = fenceMatch.group(1);
      } else if (!text.startsWith(">")
          && !line.startsWith("    ")
          && !line.startsWith("\t")
          && !text.startsWith("<")) {
        result.append(line);
      }
      result.append('\n');
    }
    return result.toString();
  }
}
