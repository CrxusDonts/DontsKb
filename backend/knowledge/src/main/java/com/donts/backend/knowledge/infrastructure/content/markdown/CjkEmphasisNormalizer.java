package com.donts.backend.knowledge.infrastructure.content.markdown;

import java.util.HashMap;
import java.util.Map;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.commonmark.text.Characters;

/**
 * CommonMark 中文全角标点紧邻粗体定界符的轻量线性预处理与哨兵清理器。
 *
 * <p>CommonMark 严格左右翼规则下，紧邻中文全角开/闭标点且另一侧为汉字或字母数字的 {@code **}/{@code __}
 * 会失去左/右翼资格。本类在非代码区域为受阻定界符外侧插入成对私有哨兵与窄空格，并在构建 AST 文本节点前剥离，
 * 确保零不可见字符泄漏且原样保留代码块、行内代码与转义星号。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class CjkEmphasisNormalizer {
  /**
   * 私有区前置哨兵字符，与窄空格成对插入到受阻开定界符外侧。
   */
  private static final char OPEN_MARKER = '\uE000';

  /**
   * 私有区后置哨兵字符，与窄空格成对插入到受阻闭定界符外侧。
   */
  private static final char CLOSE_MARKER = '\uE001';

  /**
   * 属于 Unicode Zs 空白但不会触发 CommonMark 块结构、硬换行或链接截断的窄空格。
   */
  private static final char BOUNDARY_SPACE = '\u200A';

  /**
   * 插入在受阻开定界符前的成对私有边界序列。
   */
  private static final String OPEN_SENTINEL = String.valueOf(OPEN_MARKER) + BOUNDARY_SPACE;

  /**
   * 插入在受阻闭定界符后的成对私有边界序列。
   */
  private static final String CLOSE_SENTINEL = String.valueOf(BOUNDARY_SPACE) + CLOSE_MARKER;

  /**
   * 紧邻粗体定界符时易破坏 CommonMark 左右翼判定的中文全角标点集合。
   */
  private static final String FULLWIDTH_CJK_PUNCTUATION = "“”‘’（）【】《》「」『』〈〉〔〕！？。：；、，…—～％";

  /**
   * 识别并规范化非代码区域的中文标点粗体边界；无需改写时直接返回原文且零额外分配。
   *
   * @param markdown 原始 Markdown 文本
   * @return 规范化文本与是否插入哨兵的标记
   */
  static Result normalize(String markdown) {
    if (markdown == null || markdown.isEmpty()) {
      return new Result(markdown, false);
    }
    if (markdown.indexOf("**") < 0 && markdown.indexOf("__") < 0) {
      return new Result(markdown, false);
    }
    ScanState state = new ScanState(markdown);
    state.scan();
    return state.finish();
  }

  /**
   * 精确剥离预处理阶段插入的成对私有边界哨兵，不改变原文中任何真实空白或字符。
   *
   * @param text 待清理的文本片段
   * @return 清理后的文本
   */
  static String stripSentinels(String text) {
    if (text == null || text.isEmpty()) {
      return text;
    }
    if (text.indexOf(OPEN_MARKER) < 0 && text.indexOf(CLOSE_MARKER) < 0) {
      return text;
    }
    return text.replace(OPEN_SENTINEL, "").replace(CLOSE_SENTINEL, "");
  }

  private static boolean isWhitespace(int codePoint) {
    return codePoint == 0 || Characters.isWhitespaceCodePoint(codePoint);
  }

  private static boolean isPunctuation(int codePoint) {
    return codePoint != 0 && Characters.isPunctuationCodePoint(codePoint);
  }

  private static boolean isFullwidthCjkPunctuation(int codePoint) {
    return codePoint <= Character.MAX_VALUE && FULLWIDTH_CJK_PUNCTUATION.indexOf(codePoint) >= 0;
  }

  private static boolean isCjkCharacter(int codePoint) {
    Character.UnicodeScript script = Character.UnicodeScript.of(codePoint);
    return script == Character.UnicodeScript.HAN
        || script == Character.UnicodeScript.HIRAGANA
        || script == Character.UnicodeScript.KATAKANA
        || script == Character.UnicodeScript.HANGUL
        || script == Character.UnicodeScript.BOPOMOFO;
  }

  private static boolean isAsciiPunctuation(char ch) {
    return (ch >= '!' && ch <= '/')
        || (ch >= ':' && ch <= '@')
        || (ch >= '[' && ch <= '`')
        || (ch >= '{' && ch <= '~');
  }

  private static int findLineEnd(String text, int start, int length) {
    int index = start;
    while (index < length) {
      char ch = text.charAt(index);
      if (ch == '\n' || ch == '\r') {
        return index;
      }
      index++;
    }
    return length;
  }

  private static int skipLineBreak(String text, int lineEnd, int length) {
    if (lineEnd >= length) {
      return length;
    }
    if (text.charAt(lineEnd) == '\r' && lineEnd + 1 < length && text.charAt(lineEnd + 1) == '\n') {
      return lineEnd + 2;
    }
    return lineEnd + 1;
  }

  private static int advanceSameChar(String text, int start, int limit, char expected) {
    int index = start;
    while (index < limit && text.charAt(index) == expected) {
      index++;
    }
    return index;
  }

  /**
   * 规范化结果，供导入计划在需要时开启哨兵清理。
   *
   * @param normalized       供 CommonMark 解析的规范化文本
   * @param insertedSentinel 是否至少插入过一处内部私有哨兵边界
   */
  record Result(String normalized, boolean insertedSentinel) {}

  /**
   * 单行引用前缀扫描结果。
   *
   * @param quoteDepth   当前行开头的引用嵌套层数
   * @param contentStart 去除引用前缀后的正文起始偏移
   */
  private record QuotePrefix(int quoteDepth, int contentStart) {}

  /**
   * 单行缩进测量结果。
   *
   * @param columns       展开制表符后的前导列数
   * @param firstNonSpace 首个非空白字符偏移量
   */
  private record LineIndent(int columns, int firstNonSpace) {}

  /**
   * 定界符两侧码点与 CommonMark 左右翼资格。
   *
   * @param before        定界符左侧码点，0 表示行首
   * @param after         定界符右侧码点，0 表示行尾
   * @param leftFlanking  是否满足 CommonMark 左翼定界符规则
   * @param rightFlanking 是否满足 CommonMark 右翼定界符规则
   */
  private record Flanking(int before, int after, boolean leftFlanking, boolean rightFlanking) {
    private static Flanking of(int before, int after) {
      boolean beforeWhitespace = isWhitespace(before);
      boolean afterWhitespace = isWhitespace(after);
      boolean beforePunct = isPunctuation(before);
      boolean afterPunct = isPunctuation(after);
      boolean left = !afterWhitespace && (!afterPunct || beforeWhitespace || beforePunct);
      boolean right = !beforeWhitespace && (!beforePunct || afterWhitespace || afterPunct);
      return new Flanking(before, after, left, right);
    }

    private boolean canOpen(char delimiter) {
      if (delimiter == '*') {
        return leftFlanking;
      }
      return leftFlanking && (!rightFlanking || isPunctuation(before));
    }

    private boolean canClose(char delimiter) {
      if (delimiter == '*') {
        return rightFlanking;
      }
      return rightFlanking && (!leftFlanking || isPunctuation(after));
    }

    private boolean needsOpenSentinel() {
      if (isWhitespace(before) || isPunctuation(before) || isWhitespace(after)) {
        return false;
      }
      return isPunctuation(after) && (isFullwidthCjkPunctuation(after) || isCjkCharacter(before));
    }

    private boolean needsCloseSentinel() {
      if (isWhitespace(before) || isWhitespace(after) || isPunctuation(after)) {
        return false;
      }
      return isPunctuation(before) && (isFullwidthCjkPunctuation(before) || isCjkCharacter(after));
    }
  }

  /**
   * 线性状态机，按行跟踪围栏代码块、缩进代码块、引用深度及段落内粗体开闭状态。
   */
  private static final class ScanState {
    /**
     * 原始 Markdown 输入文本。
     */
    private final String source;

    /**
     * 原始文本长度。
     */
    private final int length;

    /**
     * 记录当前段落内已证实无匹配闭合反引号长度的扫描上界，防止反引号回溯退化。
     */
    private final Map<Integer, Integer> unmatchedBacktickLimit = new HashMap<>();

    /**
     * 延迟分配的输出缓冲，仅在首次插入哨兵时创建。
     */
    private StringBuilder output;

    /**
     * 已同步复制到输出缓冲的原文偏移量。
     */
    private int copied;

    /**
     * 当前围栏代码块的围栏字符（反引号或波浪号），0 表示不在围栏内。
     */
    private char fenceChar;

    /**
     * 当前围栏代码块的开围栏长度。
     */
    private int fenceLength;

    /**
     * 当前围栏代码块所在的引用嵌套深度。
     */
    private int fenceQuoteDepth;

    /**
     * 当前围栏代码块开围栏的缩进列数。
     */
    private int fenceIndent;

    /**
     * 上一行是否为空行（或处于顶层缩进代码块延续态）。
     */
    private boolean previousLineBlank = true;

    /**
     * 上一行剥离出的引用嵌套深度，用于检测引用层级加深导致的段落边界。
     */
    private int previousQuoteDepth;

    /**
     * 当前块是否位于列表上下文内，避免将列表项续段误判为缩进代码块。
     */
    private boolean inList;

    /**
     * 当前段落是否存在未闭合的双星号粗体区间。
     */
    private boolean openStar;

    /**
     * 当前段落是否存在未闭合的双下划线粗体区间。
     */
    private boolean openUnderscore;

    private ScanState(String source) {
      this.source = source;
      this.length = source.length();
    }

    private void scan() {
      int pos = 0;
      while (pos < length) {
        int lineEnd = findLineEnd(source, pos, length);
        int nextLine = skipLineBreak(source, lineEnd, length);
        pos = processLine(pos, lineEnd, nextLine);
      }
    }

    private Result finish() {
      if (output == null) {
        return new Result(source, false);
      }
      output.append(source, copied, length);
      return new Result(output.toString(), true);
    }

    private int processLine(int lineStart, int lineEnd, int nextLine) {
      // 1. 先剥离引用前缀，检查当前是否仍在围栏代码块内。
      QuotePrefix prefix = scanQuotePrefix(lineStart, lineEnd);
      if (fenceChar != 0) {
        if (prefix.quoteDepth() < fenceQuoteDepth) {
          fenceChar = 0;
          resetParagraphState();
        } else {
          if (isClosingFence(prefix.contentStart(), lineEnd)) {
            fenceChar = 0;
            previousLineBlank = false;
          }
          return nextLine;
        }
      }

      // 2. 测量前导缩进，跳过空行、顶层缩进代码块、围栏开行与分隔线。
      if (prefix.quoteDepth() > previousQuoteDepth) {
        resetParagraphState();
      }
      previousQuoteDepth = prefix.quoteDepth();
      LineIndent indent = measureIndent(prefix.contentStart(), lineEnd);
      if (indent.firstNonSpace() >= lineEnd) {
        resetParagraphState();
        previousLineBlank = true;
        inList = false;
        return nextLine;
      }
      if (previousLineBlank && !inList && indent.columns() >= 4) {
        return nextLine;
      }
      if ((indent.columns() <= 3 || inList)
          && tryStartFence(
              indent.firstNonSpace(), lineEnd, prefix.quoteDepth(), indent.columns())) {
        resetParagraphState();
        previousLineBlank = false;
        inList = false;
        return nextLine;
      }
      if (indent.columns() <= 3 && isThematicBreak(indent.firstNonSpace(), lineEnd)) {
        resetParagraphState();
        previousLineBlank = false;
        inList = false;
        return nextLine;
      }

      // 3. 识别单行 ATX 标题或列表起始项后，扫描行内文本并处理跨行行内代码跨度。
      return scanContentLine(prefix.quoteDepth(), indent, lineEnd, nextLine);
    }

    private int scanContentLine(int quoteDepth, LineIndent indent, int lineEnd, int nextLine) {
      int inlineStart = indent.firstNonSpace();
      boolean heading = indent.columns() <= 3 && isAtxHeading(inlineStart, lineEnd);
      if (heading) {
        resetParagraphState();
        previousLineBlank = false;
        inList = false;
        int afterHashes = advanceSameChar(source, inlineStart, lineEnd, '#');
        int afterLine = scanInline(afterHashes, lineEnd, false);
        resetParagraphState();
        return afterLine;
      }

      int listInlineStart =
          (indent.columns() <= 3 || inList) ? matchListItemStart(inlineStart, lineEnd) : -1;
      if (listInlineStart >= 0) {
        resetParagraphState();
        previousLineBlank = false;
        inList = true;
        LineIndent afterMarker = measureIndent(listInlineStart, lineEnd);
        int markerIndent =
            indent.columns() + (listInlineStart - inlineStart) + afterMarker.columns();
        if (tryStartFence(afterMarker.firstNonSpace(), lineEnd, quoteDepth, markerIndent)) {
          return nextLine;
        }
        return scanInline(listInlineStart, lineEnd, false);
      }

      previousLineBlank = false;
      boolean tableRow = source.charAt(inlineStart) == '|';
      return scanInline(inlineStart, lineEnd, tableRow);
    }

    private int scanInline(int lineInlineStart, int initialLineEnd, boolean tableRow) {
      int index = lineInlineStart;
      int currentLineEnd = initialLineEnd;
      while (index < currentLineEnd) {
        char ch = source.charAt(index);
        if (ch == '\\') {
          index =
              (index + 1 < currentLineEnd && isAsciiPunctuation(source.charAt(index + 1)))
                  ? index + 2
                  : index + 1;
          continue;
        }
        if (ch == '`') {
          int runEnd = advanceSameChar(source, index, currentLineEnd, '`');
          int closeEnd = findClosingBackticks(runEnd, runEnd - index);
          if (closeEnd > 0) {
            index = closeEnd;
            if (index > currentLineEnd) {
              currentLineEnd = findLineEnd(source, index, length);
            }
          } else {
            index = runEnd;
          }
          continue;
        }
        if (ch == '*' || ch == '_') {
          int runEnd = advanceSameChar(source, index, currentLineEnd, ch);
          if (runEnd - index >= 2) {
            handleDelimiterRun(ch, index, runEnd, lineInlineStart, currentLineEnd);
          }
          index = runEnd;
          continue;
        }
        if (ch == '|' && tableRow) {
          openStar = false;
          openUnderscore = false;
        }
        index++;
      }
      return skipLineBreak(source, currentLineEnd, length);
    }

    private void handleDelimiterRun(
        char delimiter, int runStart, int runEnd, int lineInlineStart, int lineEnd) {
      int before = runStart > lineInlineStart ? Character.codePointBefore(source, runStart) : 0;
      int after = runEnd < lineEnd ? Character.codePointAt(source, runEnd) : 0;
      Flanking flanking = Flanking.of(before, after);
      boolean currentlyOpen = delimiter == '*' ? openStar : openUnderscore;

      if (!currentlyOpen) {
        if (flanking.canOpen(delimiter)) {
          setOpen(delimiter, true);
        } else if (flanking.needsOpenSentinel()) {
          insertSentinel(runStart, OPEN_SENTINEL);
          setOpen(delimiter, true);
        }
        return;
      }

      if (flanking.canClose(delimiter)) {
        int runLength = runEnd - runStart;
        boolean reopens = runLength >= 4 && runLength % 2 == 0 && flanking.canOpen(delimiter);
        setOpen(delimiter, reopens);
      } else if (flanking.needsCloseSentinel()) {
        insertSentinel(runEnd, CLOSE_SENTINEL);
        setOpen(delimiter, false);
      }
    }

    private void setOpen(char delimiter, boolean value) {
      if (delimiter == '*') {
        openStar = value;
      } else {
        openUnderscore = value;
      }
    }

    private void insertSentinel(int insertOffset, String sentinel) {
      if (output == null) {
        output = new StringBuilder(length + 16);
      }
      output.append(source, copied, insertOffset).append(sentinel);
      copied = insertOffset;
    }

    private void resetParagraphState() {
      openStar = false;
      openUnderscore = false;
      unmatchedBacktickLimit.clear();
    }

    private int findClosingBackticks(int searchStart, int tickCount) {
      Integer failedLimit = unmatchedBacktickLimit.get(tickCount);
      if (failedLimit != null && searchStart < failedLimit) {
        return -1;
      }
      int pos = searchStart;
      while (pos < length) {
        char ch = source.charAt(pos);
        if (ch == '\r' || ch == '\n') {
          int nextLine = skipLineBreak(source, pos, length);
          if (isParagraphBreakerLine(nextLine)) {
            unmatchedBacktickLimit.put(tickCount, nextLine);
            return -1;
          }
          pos = nextLine;
          continue;
        }
        if (ch == '`') {
          int runEnd = advanceSameChar(source, pos, length, '`');
          if (runEnd - pos == tickCount) {
            return runEnd;
          }
          pos = runEnd;
          continue;
        }
        pos++;
      }
      unmatchedBacktickLimit.put(tickCount, length);
      return -1;
    }

    private boolean isParagraphBreakerLine(int lineStart) {
      if (lineStart >= length) {
        return true;
      }
      int lineEnd = findLineEnd(source, lineStart, length);
      QuotePrefix prefix = scanQuotePrefix(lineStart, lineEnd);
      LineIndent indent = measureIndent(prefix.contentStart(), lineEnd);
      if (indent.firstNonSpace() >= lineEnd) {
        return true;
      }
      if (indent.columns() > 3) {
        return false;
      }
      int pos = indent.firstNonSpace();
      return isFenceOpener(pos, lineEnd)
          || isAtxHeading(pos, lineEnd)
          || isThematicBreak(pos, lineEnd);
    }

    private QuotePrefix scanQuotePrefix(int lineStart, int lineEnd) {
      int pos = lineStart;
      int depth = 0;
      while (pos < lineEnd) {
        int probe = pos;
        int spaces = 0;
        while (probe < lineEnd && spaces < 3 && source.charAt(probe) == ' ') {
          probe++;
          spaces++;
        }
        if (probe >= lineEnd || source.charAt(probe) != '>') {
          break;
        }
        depth++;
        pos = probe + 1;
        if (pos < lineEnd && source.charAt(pos) == ' ') {
          pos++;
        }
      }
      return new QuotePrefix(depth, pos);
    }

    private LineIndent measureIndent(int start, int lineEnd) {
      int pos = start;
      int columns = 0;
      while (pos < lineEnd) {
        char ch = source.charAt(pos);
        if (ch == ' ') {
          columns++;
          pos++;
        } else if (ch == '\t') {
          columns += 4 - (columns % 4);
          pos++;
        } else {
          break;
        }
      }
      return new LineIndent(columns, pos);
    }

    private boolean tryStartFence(int pos, int lineEnd, int quoteDepth, int indentColumns) {
      if (!isFenceOpener(pos, lineEnd)) {
        return false;
      }
      char marker = source.charAt(pos);
      int runEnd = advanceSameChar(source, pos, lineEnd, marker);
      fenceChar = marker;
      fenceLength = runEnd - pos;
      fenceQuoteDepth = quoteDepth;
      fenceIndent = indentColumns;
      return true;
    }

    private boolean isFenceOpener(int pos, int lineEnd) {
      if (pos >= lineEnd) {
        return false;
      }
      char marker = source.charAt(pos);
      if (marker != '`' && marker != '~') {
        return false;
      }
      int runEnd = advanceSameChar(source, pos, lineEnd, marker);
      if (runEnd - pos < 3) {
        return false;
      }
      if (marker == '`') {
        for (int i = runEnd; i < lineEnd; i++) {
          if (source.charAt(i) == '`') {
            return false;
          }
        }
      }
      return true;
    }

    private boolean isClosingFence(int contentStart, int lineEnd) {
      LineIndent indent = measureIndent(contentStart, lineEnd);
      if (indent.columns() > fenceIndent + 3 || indent.firstNonSpace() >= lineEnd) {
        return false;
      }
      int pos = indent.firstNonSpace();
      if (source.charAt(pos) != fenceChar) {
        return false;
      }
      int runEnd = advanceSameChar(source, pos, lineEnd, fenceChar);
      if (runEnd - pos < fenceLength) {
        return false;
      }
      for (int i = runEnd; i < lineEnd; i++) {
        char ch = source.charAt(i);
        if (ch != ' ' && ch != '\t') {
          return false;
        }
      }
      return true;
    }

    private boolean isThematicBreak(int pos, int lineEnd) {
      char marker = source.charAt(pos);
      if (marker != '-' && marker != '*' && marker != '_') {
        return false;
      }
      int count = 0;
      for (int i = pos; i < lineEnd; i++) {
        char ch = source.charAt(i);
        if (ch == marker) {
          count++;
        } else if (ch != ' ' && ch != '\t') {
          return false;
        }
      }
      return count >= 3;
    }

    private boolean isAtxHeading(int pos, int lineEnd) {
      if (source.charAt(pos) != '#') {
        return false;
      }
      int runEnd = advanceSameChar(source, pos, lineEnd, '#');
      int hashes = runEnd - pos;
      if (hashes < 1 || hashes > 6) {
        return false;
      }
      return runEnd == lineEnd || source.charAt(runEnd) == ' ' || source.charAt(runEnd) == '\t';
    }

    private int matchListItemStart(int pos, int lineEnd) {
      char first = source.charAt(pos);
      if (first == '-' || first == '*' || first == '+') {
        int next = pos + 1;
        if (next == lineEnd || source.charAt(next) == ' ' || source.charAt(next) == '\t') {
          return next;
        }
        return -1;
      }
      int digitsEnd = pos;
      while (digitsEnd < lineEnd
          && digitsEnd - pos < 9
          && Character.isDigit(source.charAt(digitsEnd))) {
        digitsEnd++;
      }
      if (digitsEnd == pos || digitsEnd >= lineEnd) {
        return -1;
      }
      char punctuation = source.charAt(digitsEnd);
      if (punctuation != '.' && punctuation != ')') {
        return -1;
      }
      int next = digitsEnd + 1;
      if (next == lineEnd || source.charAt(next) == ' ' || source.charAt(next) == '\t') {
        return next;
      }
      return -1;
    }
  }
}
