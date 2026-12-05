package com.donts.backend.knowledge.infrastructure.content.markdown;

import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * CommonMark 行级块语法扫描器：识别引用前缀、前导缩进、围栏代码块开闭、分隔线、ATX 标题与列表起始标记。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class MarkdownLineSyntax {
  /**
   * 单行引用前缀扫描结果。
   *
   * @param quoteDepth   当前行开头的引用嵌套层数
   * @param contentStart 去除引用前缀后的正文起始偏移
   */
  record QuotePrefix(int quoteDepth, int contentStart) {}

  /**
   * 单行缩进测量结果。
   *
   * @param columns       展开制表符后的前导列数
   * @param firstNonSpace 首个非空白字符偏移量
   */
  record LineIndent(int columns, int firstNonSpace) {}

  static int findLineEnd(String text, int start, int length) {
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

  static int skipLineBreak(String text, int lineEnd, int length) {
    if (lineEnd >= length) {
      return length;
    }
    if (text.charAt(lineEnd) == '\r' && lineEnd + 1 < length && text.charAt(lineEnd + 1) == '\n') {
      return lineEnd + 2;
    }
    return lineEnd + 1;
  }

  static int advanceSameChar(String text, int start, int limit, char expected) {
    int index = start;
    while (index < limit && text.charAt(index) == expected) {
      index++;
    }
    return index;
  }

  static QuotePrefix scanQuotePrefix(String source, int lineStart, int lineEnd) {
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

  static LineIndent measureIndent(String source, int start, int lineEnd) {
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

  static boolean isParagraphBreakerLine(String source, int lineStart, int length) {
    if (lineStart >= length) {
      return true;
    }
    int lineEnd = findLineEnd(source, lineStart, length);
    QuotePrefix prefix = scanQuotePrefix(source, lineStart, lineEnd);
    LineIndent indent = measureIndent(source, prefix.contentStart(), lineEnd);
    if (indent.firstNonSpace() >= lineEnd) {
      return true;
    }
    if (indent.columns() > 3) {
      return false;
    }
    int pos = indent.firstNonSpace();
    return isFenceOpener(source, pos, lineEnd)
        || isAtxHeading(source, pos, lineEnd)
        || isThematicBreak(source, pos, lineEnd);
  }

  static boolean isFenceOpener(String source, int pos, int lineEnd) {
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

  static boolean isClosingFence(
      String source,
      int contentStart,
      int lineEnd,
      char fenceChar,
      int fenceLength,
      int fenceIndent) {
    LineIndent indent = measureIndent(source, contentStart, lineEnd);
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

  static boolean isThematicBreak(String source, int pos, int lineEnd) {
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

  static boolean isAtxHeading(String source, int pos, int lineEnd) {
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

  static int matchListItemStart(String source, int pos, int lineEnd) {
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
