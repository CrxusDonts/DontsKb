package com.donts.backend.agent.domain.conversation.service;

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 会话标题纯领域格式化与清洗器：负责首条用户消息的即时占位标题生成以及异步模型输出标题的清洗校验。
 *
 * <p>零框架依赖，严格按 Unicode 码点计数与截断，保证多字节中文与 Emoji 代理对不被拆断。
 */
public final class ConversationTitleFormatter {
  /** 清洗后为空时的默认会话标题。 */
  public static final String DEFAULT_TITLE = "新对话";

  /** 即时占位标题允许的最大 Unicode 码点数（含末尾省略号）。 */
  public static final int PLACEHOLDER_MAX_CODE_POINTS = 36;

  /** 模型生成标题允许的最小 Unicode 码点数。 */
  public static final int GENERATED_MIN_CODE_POINTS = 2;

  /** 模型生成标题允许的最大 Unicode 码点数。 */
  public static final int GENERATED_MAX_CODE_POINTS = 48;

  /** 截断占位标题时追加的省略号。 */
  private static final String ELLIPSIS = "…";

  /** 单个空白替换符。 */
  private static final String SINGLE_SPACE = " ";

  /** 正则首捕获组替换符。 */
  private static final String FIRST_GROUP = "$1";

  /** 前端可视化斜杠命令展开的固定引导前缀模式列表。 */
  private static final List<Pattern> VISUAL_COMMAND_PREFIXES =
      List.of(
          Pattern.compile("^请(?:优先)?使用[^：:\\r\\n]{1,40}[：:]\\s*"),
          Pattern.compile("^请先参考内置技能\\s+interactive-visual[，,][^：:\\r\\n]{1,40}[：:]\\s*"),
          Pattern.compile(
              "^请用[^：:\\r\\n（(]{1,20}[（(][^）)：:\\r\\n]{1,60}[）)][^：:\\r\\n]{1,30}[：:]\\s*"),
          Pattern.compile(
              "^请生成一个[^：:\\r\\n]{1,30}[（(]dontskb-widget[）)][^：:\\r\\n]{1,20}[：:]\\s*"));

  /** 独立行的围栏代码块起止标记（含可选语言标识）。 */
  private static final Pattern FENCE_LINE =
      Pattern.compile("(?m)^[ \\t]*(?:`{3,}|~{3,})[ \\t]*[A-Za-z0-9_+.#-]*[ \\t]*$");

  /** 行内残留的连续围栏反引号或波浪号。 */
  private static final Pattern FENCE_INLINE = Pattern.compile("`{3,}|~{3,}");

  /** Markdown 图片语法，保留替代文本。 */
  private static final Pattern IMAGE_LINK = Pattern.compile("!\\[([^\\]]*)]\\([^)]*\\)");

  /** Markdown 链接语法，保留链接标签文本。 */
  private static final Pattern MARKDOWN_LINK = Pattern.compile("\\[([^\\]]*)]\\([^)]*\\)");

  /** 尖括号包裹的裸链接。 */
  private static final Pattern ANGLE_URL = Pattern.compile("<https?://[^>\\s]+>");

  /** 裸露 HTTP/HTTPS URL。 */
  private static final Pattern BARE_URL = Pattern.compile("https?://\\S+");

  /** 行首引用标记（支持嵌套 >）。 */
  private static final Pattern BLOCKQUOTE_PREFIX = Pattern.compile("(?m)^[ \\t]*(?:>[ \\t]*)+");

  /** 行首 Markdown 标题标记（# 到 ######）。 */
  private static final Pattern HEADING_PREFIX = Pattern.compile("(?m)^[ \\t]*#{1,6}[ \\t]+");

  /** 行首无序与有序列表标记。 */
  private static final Pattern LIST_PREFIX =
      Pattern.compile("(?m)^[ \\t]*(?:[-*+][ \\t]+|\\d+[.)][ \\t]+)");

  /** 行首任务列表勾选框标记。 */
  private static final Pattern TASK_LIST_PREFIX = Pattern.compile("(?m)^[ \\t]*\\[[ xX]][ \\t]+");

  /** 粗体、双下划线与删除线标记。 */
  private static final Pattern BOLD_OR_STRIKE = Pattern.compile("\\*\\*|__|~~");

  /** 单星号斜体标记。 */
  private static final Pattern EMPHASIS_STAR = Pattern.compile("\\*([^\\r\\n*]+)\\*");

  /** 词边界单下划线斜体标记（保留标识符内部下划线）。 */
  private static final Pattern EMPHASIS_UNDERSCORE =
      Pattern.compile("(?<![\\p{L}\\p{N}])_([^\\r\\n_]+)_(?![\\p{L}\\p{N}])");

  /** 除常见空白外的 ASCII 控制字符。 */
  private static final Pattern CONTROL_CHARS =
      Pattern.compile("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]");

  /** 连续空白字符折叠模式。 */
  private static final Pattern WHITESPACE = Pattern.compile("\\s+");

  /** 模型输出常见的前置引导标签（如「标题：」「Title:」）。 */
  private static final Pattern GENERATED_LABEL =
      Pattern.compile(
          "(?i)^(?:标题|会话标题|对话标题|title|conversation\\s+title|chat\\s+title)\\s*[:：]\\s*");

  /** 模型输出行首可能附带的 Markdown 标题井号。 */
  private static final Pattern GENERATED_HEADING = Pattern.compile("^#+\\s*");

  /** 模型输出末尾应剥离的句末标点。 */
  private static final Pattern GENERATED_TRAILING_PUNCT = Pattern.compile("[。.！!？?：:；;]+$");

  /** 生成标题清洗最多迭代轮数，防止多重包裹残留。 */
  private static final int MAX_SANITIZE_PASSES = 6;

  private ConversationTitleFormatter() {}

  /**
   * 将首条用户消息或任务目标清洗为即时展示的简洁占位标题（最多 36 个 Unicode 码点）。
   *
   * @param raw 原始用户输入文本，可为空
   * @return 清洗并安全截断后的占位标题；清洗后为空时返回 {@link #DEFAULT_TITLE}
   */
  public static String placeholder(String raw) {
    if (raw == null || raw.isBlank()) {
      return DEFAULT_TITLE;
    }
    String text = CONTROL_CHARS.matcher(raw).replaceAll("");
    text = stripVisualCommandPrefix(text);
    text = FENCE_LINE.matcher(text).replaceAll("");
    text = FENCE_INLINE.matcher(text).replaceAll("");
    text = IMAGE_LINK.matcher(text).replaceAll(FIRST_GROUP);
    text = MARKDOWN_LINK.matcher(text).replaceAll(FIRST_GROUP);
    text = ANGLE_URL.matcher(text).replaceAll("");
    text = BARE_URL.matcher(text).replaceAll("");
    text = stripLinePrefixes(text);
    text = stripInlineMarkdown(text);
    text = WHITESPACE.matcher(text).replaceAll(SINGLE_SPACE).strip();
    if (text.isEmpty()) {
      return DEFAULT_TITLE;
    }
    int codePoints = text.codePointCount(0, text.length());
    if (codePoints <= PLACEHOLDER_MAX_CODE_POINTS) {
      return text;
    }
    int cut = text.offsetByCodePoints(0, PLACEHOLDER_MAX_CODE_POINTS - 1);
    String prefix = text.substring(0, cut).stripTrailing();
    return prefix.isEmpty() ? DEFAULT_TITLE : prefix + ELLIPSIS;
  }

  /**
   * 剥离前端可视化斜杠命令展开的固定引导前缀；仅在剥离后剩余主题非空时生效，避免空参数追问被洗空。
   *
   * @param raw 原始用户提示文本，可为空
   * @return 剥离前缀后的主题文本；未命中前缀或剩余内容为空白时原样返回
   */
  public static String stripVisualCommandPrefix(String raw) {
    if (raw == null || raw.isBlank()) {
      return raw;
    }
    String trimmed = raw.stripLeading();
    for (Pattern prefix : VISUAL_COMMAND_PREFIXES) {
      Matcher matcher = prefix.matcher(trimmed);
      if (matcher.find()) {
        String remainder = trimmed.substring(matcher.end()).stripLeading();
        return remainder.isEmpty() ? raw : remainder;
      }
    }
    return raw;
  }

  /**
   * 清洗并校验模型生成的候选会话标题。
   *
   * @param raw 模型原始输出文本，可为空
   * @return 清洗且长度在 2..48 码点范围内的纯文本标题；非法、含 NUL/孤立代理项或过短时返回 {@code null}
   */
  public static String sanitizeGenerated(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String line = firstNonBlankLine(raw);
    if (line == null || hasInvalidChars(line)) {
      return null;
    }
    String cleaned = line.strip();
    for (int i = 0; i < MAX_SANITIZE_PASSES; i++) {
      String next = cleanGeneratedPass(cleaned);
      if (next.equals(cleaned)) {
        break;
      }
      cleaned = next;
    }
    cleaned = WHITESPACE.matcher(cleaned).replaceAll(SINGLE_SPACE).strip();
    int codePoints = cleaned.codePointCount(0, cleaned.length());
    if (codePoints < GENERATED_MIN_CODE_POINTS) {
      return null;
    }
    if (codePoints > GENERATED_MAX_CODE_POINTS) {
      int cut = cleaned.offsetByCodePoints(0, GENERATED_MAX_CODE_POINTS);
      cleaned = cleaned.substring(0, cut).stripTrailing();
      if (cleaned.codePointCount(0, cleaned.length()) < GENERATED_MIN_CODE_POINTS) {
        return null;
      }
    }
    return cleaned;
  }

  private static String stripLinePrefixes(String input) {
    String text = BLOCKQUOTE_PREFIX.matcher(input).replaceAll("");
    text = HEADING_PREFIX.matcher(text).replaceAll("");
    text = LIST_PREFIX.matcher(text).replaceAll("");
    return TASK_LIST_PREFIX.matcher(text).replaceAll("");
  }

  private static String stripInlineMarkdown(String input) {
    String text = BOLD_OR_STRIKE.matcher(input).replaceAll("");
    text = EMPHASIS_STAR.matcher(text).replaceAll(FIRST_GROUP);
    text = EMPHASIS_UNDERSCORE.matcher(text).replaceAll(FIRST_GROUP);
    return text.replace("`", "").replace("*", "");
  }

  private static String firstNonBlankLine(String raw) {
    int start = 0;
    int length = raw.length();
    while (start < length) {
      int end = findLineEnd(raw, start);
      String candidate = raw.substring(start, end);
      if (!candidate.isBlank()) {
        return candidate;
      }
      start = skipLineBreak(raw, end);
    }
    return null;
  }

  private static int findLineEnd(String text, int start) {
    int length = text.length();
    for (int i = start; i < length; i++) {
      char ch = text.charAt(i);
      if (ch == '\n' || ch == '\r') {
        return i;
      }
    }
    return length;
  }

  private static int skipLineBreak(String text, int index) {
    if (index >= text.length()) {
      return index;
    }
    if (text.charAt(index) == '\r' && index + 1 < text.length() && text.charAt(index + 1) == '\n') {
      return index + 2;
    }
    return index + 1;
  }

  private static String cleanGeneratedPass(String value) {
    String text = value.strip();
    text = GENERATED_HEADING.matcher(text).replaceFirst("");
    text = stripInlineMarkdown(text).strip();
    text = GENERATED_LABEL.matcher(text).replaceFirst("").strip();
    text = stripWrappingDelimiters(text).strip();
    text = GENERATED_TRAILING_PUNCT.matcher(text).replaceFirst("").strip();
    return text;
  }

  private static String stripWrappingDelimiters(String text) {
    if (text.isEmpty()) {
      return text;
    }
    int start = 0;
    int end = text.length();
    while (start < end && isLeadingWrapper(text.charAt(start))) {
      start++;
    }
    while (end > start && isTrailingWrapper(text.charAt(end - 1))) {
      end--;
    }
    return text.substring(start, end);
  }

  private static boolean isLeadingWrapper(char ch) {
    return ch == '"'
        || ch == '\''
        || ch == '`'
        || ch == '「'
        || ch == '《'
        || ch == '“'
        || ch == '‘'
        || ch == '_';
  }

  private static boolean isTrailingWrapper(char ch) {
    return ch == '"'
        || ch == '\''
        || ch == '`'
        || ch == '」'
        || ch == '》'
        || ch == '”'
        || ch == '’'
        || ch == '_';
  }

  private static boolean hasInvalidChars(String text) {
    int length = text.length();
    for (int i = 0; i < length; i++) {
      char ch = text.charAt(i);
      if (ch == '\u0000') {
        return true;
      }
      if (Character.isHighSurrogate(ch)) {
        if (i + 1 >= length || !Character.isLowSurrogate(text.charAt(i + 1))) {
          return true;
        }
        i++;
      } else if (Character.isLowSurrogate(ch)) {
        return true;
      }
    }
    return false;
  }
}
