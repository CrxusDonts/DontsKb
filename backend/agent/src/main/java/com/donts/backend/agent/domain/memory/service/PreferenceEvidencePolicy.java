package com.donts.backend.agent.domain.memory.service;

import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Checks the provenance and minimum authority of a user sentence before it can be remembered. */
public final class PreferenceEvidencePolicy {
  /** 可跨句嵌套的起始引号。 */
  private static final String OPEN_QUOTES = "“‘「『《〈";

  /** 起始引号对应的闭合字符。 */
  private static final String CLOSE_QUOTES = "”’」』》〉";

  /** 区分普通文本与可能包含外部引用的段落。 */
  private static final Pattern EXTERNAL_FORMAT =
      Pattern.compile("(?m)^\\h*(?:>|`{3}|~{3})|^(?: {4}|\\t)|<[^>]+>");

  /** 保守屏蔽带标签和注释的外部文本。 */
  private static final Pattern HTML_BLOCK =
      Pattern.compile("(?is)<!--.*(?:-->|\\z)|<([a-z][a-z0-9:-]*)\\b[^<>]*>(?:.*</\\1\\s*>|.*\\z)");

  /** 带有或不带语言说明的 Markdown 围栏。 */
  private static final Pattern FENCE = Pattern.compile("^(`{3,}|~{3,})(.*)$");

  /** 明确引入第三方叙述或假设的标记。 */
  private static final Pattern THIRD_PARTY =
      Pattern.compile(
          "(?i)(?:^(?:引用|转述|摘录|示例|例如|假设|以下|网页中|附件中|(?:请)?翻译|for example|suppose|quoted|example:|translate)|"
              + "(?:网页|文章|来源|附件|工具|模型|助手|他|她|对方).{0,8}(?:说|写道|显示|提到|要求我|原文|引用)|"
              + "(?:the (?:webpage|article|attachment|tool|assistant)|they|he|she) (?:says?|said|wrote|quotes?|asks?))");

  /** 限定于当前任务或一次交付的表达（不含“刚才”，因“刚才”常指代刚刚总结的待记忆内容）。 */
  private static final Pattern LOCAL =
      Pattern.compile(
          "(?i)(?:这(?:次|回|篇|条|份|个任务|个项目|一?版|期)|本(?:次|篇|轮|期|文|项目|任务)|"
              + "此次|仅限|仅此|只在这里|(?:开会|会议|任务|项目)(?:结束|完成)以后|"
              + "(?<!\\p{L})(?:this|current|the next) (?:time|task|article|report|version|project|draft|reply)|"
              + "after (?:the |this )?(?:meeting|current task)|just for|for now|one[- ]time)");

  /** 显式限定仅一次生效的排他词，即使搭配“记下来”也不应写入长期记忆。 */
  private static final Pattern STRICT_ONE_OFF =
      Pattern.compile("(?i)(?:仅限|仅此|只在这里|只这一次|just for|for now|one[- ]time)");

  /** 明确要求立刻记住或写入记忆的动词表达（可安全指向“刚才/这条/这份/这篇/这次总结”等待记忆对象）。 */
  private static final Pattern EXPLICIT_REMEMBER =
      Pattern.compile(
          "(?i)(?:(?:请\\s*)?(?:帮我)?(?:记下来|记一下|记录下来|记住(?:这个|这点|这条|这些|吧|哈)?|存(?:到|进|入)记忆|写入记忆)|"
              + "记住(?:我|以后|今后|往后|每次|一律)|"
              + "(?:please )?remember (?:that )?(?:i (?:prefer|like|want)|my |to |this\\b|that\\b|it\\b|what\\b)|"
              + "\\b(?:note (?:this|that) down|save (?:this|that)(?: to memory)?)\\b)");

  /** 表明后续长期复用的时间/频度表达。 */
  private static final Pattern FUTURE =
      Pattern.compile(
          "(?i)(?:以后|今后|将来|往后|长期|惯例|从今(?:天)?起|从现在起|每次|一律|"
              + "(?:from now on|going forward|in future|always|every time)\\b|"
              + "^(?:请\\s*)?(?:别再|不要再|不必再|never again|stop asking))");

  /** 可用于独立任务复核的一般偏好与明确表达风格反馈信号。 */
  private static final Pattern GENERAL =
      Pattern.compile(
          "(?i)(?:^(?:平时|通常)?(?:我(?:的.{1,70})?(?:更|比较)?(?:通常|一向|平时|习惯|偏好|喜欢|不喜欢)|"
              + "i (?:generally |usually |typically |really )?(?:prefer|like|dislike)|"
              + "my .{1,70}(?:usually|typically|preference))|"
              + "(?:看到|看了|看着|读着|听着).{0,6}(?:就烦|烦死|难受|别扭|讨厌|不舒服)|"
              + "(?:用词|表达|语气|文风|措辞|写法|风格|回复|回答).{0,10}(?:太烂|太啰嗦|太套话|太官方|太模板|太水|太生硬|很烦|看着烦)|"
              + "(?:^|[，,、\\s])(?:我)?(?:很|挺|太|非常)?(?:讨厌|反感|受不了|不喜欢)|"
              + "(?:^|[，,、\\s])(?:请)?(?:少用|别用|不要用|别写|不要写|避免用))");

  /** 要求修改已有个人习惯或记忆的直接表达。 */
  private static final Pattern CORRECTION =
      Pattern.compile(
          "(?i)^(?:请\\s*)?(?:把(?:我(?:的)?.{0,64}(?:偏好|习惯|要求)|(?:这条|该|我的)?记忆).{0,50}(?:改成|改为|更正为|换成).+|"
              + "(?:修改|更正)(?:我(?:的)?.{0,64}(?:偏好|习惯|要求)|(?:这条|该|我的)?记忆).+|"
              + "(?:change|update|correct) (?:my .{0,64}(?:preference|rule)|(?:the |this )?memory).+)");

  /** 用户明确撤销或遗忘的表达。 */
  private static final Pattern FORGET =
      Pattern.compile(
          "(?i)^(?:请\\s*)?(?:忘记|撤销|删除(?:我|这条|记忆)|不要(?:再)?(?:记住|记得)|"
              + "(?:please )?(?:forget|remove (?:my|the)|stop remembering)\\b)");

  /** 不提供直接写入授权的句首。 */
  private static final Pattern HYPOTHETICAL =
      Pattern.compile("(?i)^(?:如果|要是|假如|not |if |imagine )");

  /** 允许有清楚目标的委婉请求。 */
  private static final Pattern POLITE_PREFIX =
      Pattern.compile(
          "(?i)^(?:请问[，, ]*)?(?:你)?(?:能不能|能否|可不可以|可以|能)(?:\\s*帮我)?\\s*|"
              + "^(?:could|can|would) you (?:please )?");

  /** 询问或提供备选项时不能更新偏好。 */
  private static final Pattern EXPLICIT_QUESTION =
      Pattern.compile("(?i)(?:还是|是否|要不要|should (?:i|you)|what if)");

  /** 可识别的领域限定，不能作为全局偏好。 */
  private static final Pattern SCOPED =
      Pattern.compile(
          "(?i)(?:周报|月报|日报|季报|年报|(?:项目|工作区|仓库)(?:中|里|内)|"
              + "(?:写|编辑|整理|制作|发布).{1,24}(?:时|的时候)|"
              + "(?:weekly|monthly|daily|quarterly) reports?|(?:for|when writing) my .{1,40}(?:reports?|drafts?))");

  /** 用于区分方向明显相反的重复观察。 */
  private static final Pattern NEGATED_PREFERENCE =
      Pattern.compile(
          "(?i)(?:不喜欢|不希望|不习惯|不允许|不要|别(?:用|写|列|说)|从不|避免|"
              + "\\b(?:dislike|avoid|never|do not|don’t|don't|without)\\b)");

  /** 明确拒绝持久化的表达。 */
  private static final Pattern NEGATED_AUTHORIZATION =
      Pattern.compile(
          "(?i)(?:(?:不(?:要|用|必|希望|想|允许)|别|请勿)(?!.{0,12}(?:让我|叫我|要求我))"
              + ".{0,12}(?:记住|记下来|记一下|记录|保存|写入|长期)|"
              + "(?:don't|do not|never) (?!ask me to ).{0,12}(?:remember|save|store|note))");

  /** 只在拒绝明确指向本人某一事物时按主题处理，其余拒绝覆盖整条消息。 */
  private static final Pattern PERSONAL_SUBJECT =
      Pattern.compile("(?i)^(?:我的|my\\s+)([\\p{L}\\p{N}][\\p{L}\\p{N} -]{0,60})$");

  /** 泛指本次沟通或全部资料时无法安全缩小拒绝范围。 */
  private static final Pattern BROAD_SUBJECT =
      Pattern.compile(
          "(?i)任何|一切|所有|全部|对话|消息|这些|这段|^(?:信息|数据|资料|隐私|个人信息|偏好|everything|data|information|preferences|messages?|conversations?)$");

  /** 操作前半句用于定位待更正或待撤回的记忆，后续比较对象不能成为目标。 */
  private static final Pattern TARGET_END = Pattern.compile("(?i)改成|改为|更正为|换成|[,，]|\\bto\\b");

  /** 可独立于命令正文的开头时间状语。 */
  private static final Pattern TARGET_INTRO =
      Pattern.compile("(?i)^(?:以后|今后|从现在起|going forward|from now on)[,，]\\s*");

  /** 一般指令需在可复用范围之后直接陈述安排，且仍需独立任务再次表达。 */
  private static final Pattern REUSABLE_DIRECTIVE =
      Pattern.compile(
          "(?i)^[\\s,，]*(?:先|直接|优先|请|应该|应|只|就|要|用|别|不要|should|start|use|begin|lead|include|avoid)");

  private PreferenceEvidencePolicy() {}

  public enum Observation {
    /** 无法充当偏好证据。 */
    INELIGIBLE,
    /** 用户明确要求后续适用。 */
    EXPLICIT,
    /** 需独立任务重复出现。 */
    REPEATED
  }

  public static boolean contains(String message, String quote) {
    return locate(message, quote) != null;
  }

  /**
   * 在用户原消息的直接语句中定位与 {@code quote} 规范化匹配的原始片段，保证后续数据库 {@code strpos} 可准确定位。
   *
   * @param message 原始用户消息
   * @param quote 待核验的引用原句
   * @return 匹配到的原始句段，未命中时返回 {@code null}
   */
  public static String locate(String message, String quote) {
    if (quote == null || quote.isBlank()) {
      return null;
    }
    String expected = normalizedSentence(quote);
    if (expected.isEmpty()) {
      return null;
    }
    for (String sentence : directSentences(message)) {
      if (normalizedSentence(sentence).equals(expected)) {
        return sentence;
      }
    }
    return null;
  }

  /** 仅将可能表达偏好、修订或撤回的直接用户原句交给后台模型。 */
  public static List<String> reviewable(String message) {
    return directSentences(message).stream()
        .filter(sentence -> PersonalMemoryPolicy.accepts(sentence))
        .filter(
            sentence ->
                observation(sentence, null) != Observation.INELIGIBLE
                    || correction(sentence)
                    || forget(sentence)
                    || scopedDirective(sentence))
        .distinct()
        .toList();
  }

  private static List<String> directSentences(String message) {
    if (message == null || message.length() > 65_536) {
      return List.of();
    }
    message = EXTERNAL_FORMAT.matcher(message).find() ? withoutExternalBlocks(message) : message;
    List<String> sentences = new ArrayList<>();
    Deque<Character> quotes = new ArrayDeque<>();
    int start = 0;
    boolean attributed = false;
    for (int i = 0; i <= message.length(); i++) {
      boolean end = i == message.length();
      char c = end ? 0 : message.charAt(i);
      if (!end && updateQuotes(quotes, message, i)) {
        continue;
      }
      if (quotes.isEmpty() && (end || sentenceBoundary(message, i, c))) {
        if (!end && isLeadingPunctuationOnly(message, start, i)) {
          start = nextStartAfterLeadingBoundary(start, i, c);
          continue;
        }
        int sentenceEnd = isQuestionMark(c) ? i + 1 : i;
        String candidate = message.substring(start, sentenceEnd).strip();
        String plain = outsideQuotes(candidate).strip();
        boolean thirdParty = THIRD_PARTY.matcher(plain).find();
        if (!attributed && !thirdParty && !normalizedSentence(plain).isEmpty()) {
          sentences.add(candidate);
        }
        attributed |= thirdParty || introducesContext(candidate, plain);
        start = i + 1;
      }
    }
    return permittedSentences(sentences);
  }

  private static int nextStartAfterLeadingBoundary(int start, int index, char ch) {
    return ch == '\r' || ch == '\n' ? index + 1 : start;
  }

  private static boolean isQuestionMark(char ch) {
    return ch == '?' || ch == '？';
  }

  private static List<String> permittedSentences(List<String> sentences) {
    List<String> deniedSubjects = new ArrayList<>();
    for (String sentence : sentences) {
      String plain = outsideQuotes(sentence);
      Matcher refusal = NEGATED_AUTHORIZATION.matcher(plain);
      if (refusal.find()) {
        Matcher subject = PERSONAL_SUBJECT.matcher(plain.substring(refusal.end()).strip());
        if (!subject.matches() || BROAD_SUBJECT.matcher(subject.group(1)).find()) {
          return sentences.stream().filter(PreferenceEvidencePolicy::forget).toList();
        }
        deniedSubjects.add(subject.group(1));
      }
    }
    if (!deniedSubjects.isEmpty()) {
      // 拒绝某项资料时只保留独立的长期指令或撤回，不把相邻的个人事实当作新证据。
      sentences.removeIf(
          sentence ->
              !forget(sentence)
                  && (observation(sentence, null) != Observation.EXPLICIT
                      || deniedSubjects.stream().anyMatch(subject -> mentions(sentence, subject))));
    }
    return sentences;
  }

  private static String withoutExternalBlocks(String message) {
    String plain = HTML_BLOCK.matcher(message).replaceAll("\n");
    StringBuilder result = new StringBuilder(plain.length());
    String fence = null;
    boolean markdownQuote = false;
    for (String line : plain.split("\\R", -1)) {
      String text = line.stripLeading();
      Matcher fenceMatch = FENCE.matcher(text);
      if (fence != null) {
        if (fenceMatch.matches()
            && fenceMatch.group(1).startsWith(fence)
            && fenceMatch.group(2).isBlank()) {
          fence = null;
        }
      } else if (text.isEmpty()) {
        markdownQuote = false;
      } else if (markdownQuote || text.startsWith(">")) {
        markdownQuote = true;
      } else if (fenceMatch.matches()) {
        fence = fenceMatch.group(1);
      } else if (!line.startsWith("    ") && !line.startsWith("\t") && !text.startsWith("<")) {
        result.append(line);
      }
      result.append('\n');
    }
    return result.toString();
  }

  private static boolean sentenceBoundary(String message, int index, char c) {
    return "。！？!?；;\r\n".indexOf(c) >= 0
        || c == '.'
            && (index + 1 == message.length() || Character.isWhitespace(message.charAt(index + 1)));
  }

  private static boolean isLeadingPunctuationOnly(String message, int start, int end) {
    for (int i = start; i < end; i++) {
      char ch = message.charAt(i);
      if (!Character.isWhitespace(ch) && "。！？!?；;".indexOf(ch) < 0) {
        return false;
      }
    }
    return true;
  }

  private static boolean introducesContext(String candidate, String plain) {
    return candidate.endsWith("：")
        || candidate.endsWith(":")
        || LOCAL.matcher(plain).find() && (candidate.endsWith("，") || candidate.endsWith(","));
  }

  private static boolean updateQuotes(Deque<Character> quotes, String text, int index) {
    char c = text.charAt(index);
    if (!quotes.isEmpty() && quotes.peek() == c) {
      quotes.pop();
      return true;
    }
    int open = OPEN_QUOTES.indexOf(c);
    boolean singleQuote =
        c == '\'' && (index == 0 || !Character.isLetterOrDigit(text.charAt(index - 1)));
    if (open >= 0 || c == '"' || c == '`' || singleQuote) {
      quotes.push(open < 0 ? c : CLOSE_QUOTES.charAt(open));
      return true;
    }
    return false;
  }

  private static String outsideQuotes(String text) {
    StringBuilder plain = new StringBuilder(text.length());
    Deque<Character> quotes = new ArrayDeque<>();
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      plain.append(!updateQuotes(quotes, text, i) && quotes.isEmpty() ? c : ' ');
    }
    return plain.toString();
  }

  public static String normalizedSentence(String quote) {
    return quote
        .strip()
        .replaceFirst("^[？?！!。；;]+", "")
        .stripLeading()
        .replaceFirst("[。！!；;.]+$", "")
        .stripTrailing();
  }

  public static Observation observation(String quote, String scope) {
    String clean = normalizedSentence(quote);
    if (clean.isEmpty() || correction(clean) || forget(clean)) {
      return Observation.INELIGIBLE;
    }
    String plain = outsideQuotes(clean).strip();
    if (question(clean, plain)
        || HYPOTHETICAL.matcher(plain).find()
        || NEGATED_AUTHORIZATION.matcher(plain).find()) {
      return Observation.INELIGIBLE;
    }
    // 明确说“记下来/记住/存入记忆”时，“刚才/这条/这份/这篇/这次总结”指代待保存对象而非一次性范围。
    if (EXPLICIT_REMEMBER.matcher(plain).find() && !STRICT_ONE_OFF.matcher(plain).find()) {
      return Observation.EXPLICIT;
    }
    if (isLocalOnly(plain)) {
      return Observation.INELIGIBLE;
    }
    if (FUTURE.matcher(plain).find()) {
      return Observation.EXPLICIT;
    }
    return GENERAL.matcher(plain).find() || reusableDirective(plain, scope)
        ? Observation.REPEATED
        : Observation.INELIGIBLE;
  }

  private static boolean scopedDirective(String sentence) {
    String plain = outsideQuotes(sentence).strip();
    Matcher scope = SCOPED.matcher(plain);
    return scope.lookingAt() && direct(sentence) && reusableDirective(plain, scope.group());
  }

  private static boolean reusableDirective(String quote, String scope) {
    if (scope == null || scope.isBlank()) {
      return false;
    }
    String normalized = normalize(quote);
    String label = normalize(scope);
    return normalized.startsWith(label)
        && REUSABLE_DIRECTIVE.matcher(normalized.substring(label.length())).find();
  }

  public static boolean correction(String quote) {
    String clean = normalizedSentence(quote);
    return !clean.isEmpty()
        && direct(clean)
        && CORRECTION.matcher(command(outsideQuotes(clean))).find();
  }

  public static boolean forget(String quote) {
    String clean = normalizedSentence(quote);
    if (clean.isEmpty()) {
      return false;
    }
    String plain = outsideQuotes(clean).strip();
    return !question(clean, plain) && !isLocalOnly(plain) && FORGET.matcher(command(plain)).find();
  }

  public static String targetPhrase(String quote) {
    return TARGET_END.split(TARGET_INTRO.matcher(quote).replaceFirst(""), 2)[0];
  }

  public static boolean negated(String quote) {
    return NEGATED_PREFERENCE.matcher(outsideQuotes(quote)).find();
  }

  public static boolean needsScope(String quote) {
    return SCOPED.matcher(outsideQuotes(quote)).find();
  }

  public static boolean mentions(String message, String phrase) {
    String normalized = normalize(phrase);
    if (normalized.isEmpty()) {
      return false;
    }
    if (normalized
        .codePoints()
        .anyMatch(code -> Character.UnicodeScript.of(code) == Character.UnicodeScript.HAN)) {
      return normalize(message).contains(normalized);
    }
    Pattern word =
        Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(normalized) + "(?![\\p{L}\\p{N}])");
    return word.matcher(normalize(message)).find();
  }

  public static String normalize(String value) {
    return Normalizer.normalize(value.strip(), Normalizer.Form.NFKC)
        .toLowerCase(Locale.ROOT)
        .replaceAll("\\s+", " ");
  }

  private static boolean direct(String quote) {
    String plain = outsideQuotes(quote).strip();
    return !question(quote, plain)
        && !HYPOTHETICAL.matcher(plain).find()
        && !NEGATED_AUTHORIZATION.matcher(plain).find()
        && !isLocalOnly(plain);
  }

  private static boolean isLocalOnly(String plain) {
    return LOCAL.matcher(plain.replace("这条记忆", "该记忆")).find();
  }

  private static String command(String plain) {
    return POLITE_PREFIX.matcher(plain.strip()).replaceFirst("");
  }

  private static boolean question(String quote, String plain) {
    return EXPLICIT_QUESTION.matcher(plain).find()
        || (quote.endsWith("?") || quote.endsWith("？") || plain.endsWith("吗"))
            && !POLITE_PREFIX.matcher(plain).find();
  }
}
