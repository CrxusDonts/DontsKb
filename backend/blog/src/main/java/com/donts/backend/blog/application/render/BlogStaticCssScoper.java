package com.donts.backend.blog.application.render;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 静态 HTML/SVG 内联作品的 CSS 安全校验与声明式 Shadow DOM 作用域改写器。
 *
 * <p>拒绝 {@code @import}、外链 {@code url(...)}、旧式脚本 CSS 与模板闭合注入，并将作者样式中的
 * {@code :root}/{@code html}/{@code body} 与 {@code prefers-color-scheme} 媒体查询同步改写为支持
 * Shadow DOM 宿主与手动明暗主题切换的选择器。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class BlogStaticCssScoper {
  /**
   * Shadow DOM 宿主选择器。
   */
  private static final String HOST_SELECTOR = ":host";

  /**
   * 匹配 CSS 注释、字符串以及 {@code url(...)} / {@code @import} 引用以便过滤非锚点外部资源。
   */
  private static final Pattern CSS_URL =
      Pattern.compile(
          "/\\*.*?(?:\\*/|\\z)|(?:url\\(\\s*|@import\\s+(?=[\"']))(?:\"([^\"]*)\"|'([^']*)'|([^\\s)\"';]+))|\"[^\"]*\"|'[^']*'",
          Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

  /**
   * 禁止出现在内联样式中的危险 CSS 语法或模板逃逸标记。
   */
  private static final Pattern UNSAFE_CSS =
      Pattern.compile(
          "@import|</style|</template|expression\\s*\\(|-moz-binding|behavior\\s*:",
          Pattern.CASE_INSENSITIVE);

  /**
   * 用于在作用域改写前剥离 CSS 块注释的模式。
   */
  private static final Pattern CSS_COMMENT = Pattern.compile("/\\*.*?\\*/", Pattern.DOTALL);

  /**
   * 系统深色主题媒体查询匹配模式。
   */
  private static final Pattern MEDIA_PREFERS_DARK =
      Pattern.compile(
          "^@media\\s*\\(\\s*prefers-color-scheme\\s*:\\s*dark\\s*\\)$", Pattern.CASE_INSENSITIVE);

  /**
   * 系统浅色主题媒体查询匹配模式。
   */
  private static final Pattern MEDIA_PREFERS_LIGHT =
      Pattern.compile(
          "^@media\\s*\\(\\s*prefers-color-scheme\\s*:\\s*light\\s*\\)$", Pattern.CASE_INSENSITIVE);

  /**
   * 匹配待改写为 {@code :host} 的文档根伪类选择器。
   */
  private static final Pattern SELECTOR_ROOT = Pattern.compile("(?<![\\w-]):root(?![\\w-])");

  /**
   * 匹配待改写为 {@code .html-work-doc} 的 {@code html} 元素选择器。
   */
  private static final Pattern SELECTOR_HTML = Pattern.compile("(?<![.#\\w:-])html(?![\\w-])");

  /**
   * 匹配待改写为 {@code .html-work-body} 的 {@code body} 元素选择器。
   */
  private static final Pattern SELECTOR_BODY = Pattern.compile("(?<![.#\\w:-])body(?![\\w-])");

  static String scopeForShadowDom(String rawCss) {
    if (!isSafeInlineCss(rawCss)) {
      return null;
    }
    String stripped = CSS_COMMENT.matcher(rawCss).replaceAll("");
    StringBuilder out = new StringBuilder();
    return rewriteCssBlock(stripped, out, ThemeScope.NONE) ? out.toString() : null;
  }

  static boolean isSafeInlineCss(String css) {
    if (css == null || css.isEmpty()) {
      return true;
    }
    if (UNSAFE_CSS.matcher(css).find()) {
      return false;
    }
    Matcher urls = CSS_URL.matcher(css);
    while (urls.find()) {
      if (!isFragmentOnlyUrlMatch(urls)) {
        return false;
      }
    }
    return true;
  }

  private static boolean isFragmentOnlyUrlMatch(Matcher urls) {
    for (int i = 1; i <= urls.groupCount(); i++) {
      String candidate = urls.group(i);
      if (candidate != null && !candidate.strip().startsWith("#")) {
        return false;
      }
    }
    return true;
  }

  private static boolean rewriteCssBlock(String css, StringBuilder out, ThemeScope themeScope) {
    int length = css.length();
    int cursor = 0;
    while (cursor < length) {
      cursor = skipWhitespace(css, cursor);
      if (cursor >= length) {
        break;
      }
      int delimIdx = findNextTopLevelDelimiter(css, cursor);
      if (delimIdx < 0) {
        String tail = css.substring(cursor).trim();
        return tail.isEmpty() || tail.startsWith("@");
      }
      if (css.charAt(delimIdx) == ';') {
        if (!appendTopLevelStatement(css.substring(cursor, delimIdx + 1).trim(), out)) {
          return false;
        }
        cursor = delimIdx + 1;
        continue;
      }
      String prelude = css.substring(cursor, delimIdx).trim();
      int braceClose = findMatchingBrace(css, delimIdx);
      if (braceClose < 0) {
        return false;
      }
      String inner = css.substring(delimIdx + 1, braceClose);
      cursor = braceClose + 1;
      if (!rewriteBraceRule(prelude, inner, out, themeScope)) {
        return false;
      }
    }
    return true;
  }

  private static boolean appendTopLevelStatement(String statement, StringBuilder out) {
    if (statement.isEmpty()) {
      return true;
    }
    if (statement.toLowerCase(Locale.ROOT).startsWith("@import")) {
      return false;
    }
    out.append(statement).append('\n');
    return true;
  }

  private static boolean rewriteBraceRule(
      String prelude, String inner, StringBuilder out, ThemeScope themeScope) {
    if (!prelude.startsWith("@")) {
      out.append(rewriteSelectorList(prelude, themeScope)).append('{').append(inner).append("}\n");
      return true;
    }
    String lower = prelude.toLowerCase(Locale.ROOT);
    if (lower.startsWith("@keyframes")
        || lower.startsWith("@-webkit-keyframes")
        || lower.startsWith("@font-face")
        || lower.startsWith("@property")) {
      out.append(prelude).append('{').append(inner).append("}\n");
      return true;
    }
    if (MEDIA_PREFERS_DARK.matcher(prelude).matches()) {
      return emitThemeMediaBlock(
          prelude, inner, out, ThemeScope.NOT_LIGHT, ThemeScope.EXPLICIT_DARK);
    }
    if (MEDIA_PREFERS_LIGHT.matcher(prelude).matches()) {
      return emitThemeMediaBlock(
          prelude, inner, out, ThemeScope.NOT_DARK, ThemeScope.EXPLICIT_LIGHT);
    }
    out.append(prelude).append("{\n");
    if (!rewriteCssBlock(inner, out, themeScope)) {
      return false;
    }
    out.append("}\n");
    return true;
  }

  private static boolean emitThemeMediaBlock(
      String prelude,
      String inner,
      StringBuilder out,
      ThemeScope mediaGuard,
      ThemeScope explicitOverride) {
    out.append(prelude).append("{\n");
    if (!rewriteCssBlock(inner, out, mediaGuard)) {
      return false;
    }
    out.append("}\n");
    return rewriteCssBlock(inner, out, explicitOverride);
  }

  private static int skipWhitespace(String css, int cursor) {
    int i = cursor;
    while (i < css.length() && Character.isWhitespace(css.charAt(i))) {
      i++;
    }
    return i;
  }

  private static String rewriteSelectorList(String prelude, ThemeScope themeScope) {
    List<String> selectors = splitTopLevelCommas(prelude);
    List<String> rewritten = new ArrayList<>(selectors.size());
    for (String selector : selectors) {
      String trimmed = selector.trim();
      if (trimmed.isEmpty()) {
        continue;
      }
      String scoped = SELECTOR_ROOT.matcher(trimmed).replaceAll(HOST_SELECTOR);
      scoped = SELECTOR_HTML.matcher(scoped).replaceAll(".html-work-doc");
      scoped = SELECTOR_BODY.matcher(scoped).replaceAll(".html-work-body");
      rewritten.add(applyThemeScope(scoped, themeScope));
    }
    return String.join(", ", rewritten);
  }

  private static String applyThemeScope(String selector, ThemeScope scope) {
    if (scope == ThemeScope.NONE) {
      return selector;
    }
    String hostMatcher =
        switch (scope) {
          case EXPLICIT_DARK -> ":host([data-theme=\"dark\"])";
          case EXPLICIT_LIGHT -> ":host([data-theme=\"light\"])";
          case NOT_LIGHT -> ":host(:not([data-theme=\"light\"]))";
          case NOT_DARK -> ":host(:not([data-theme=\"dark\"]))";
          case NONE -> HOST_SELECTOR;
        };
    if (selector.equals(HOST_SELECTOR)) {
      return hostMatcher;
    }
    if (selector.startsWith(HOST_SELECTOR)) {
      return hostMatcher + selector.substring(HOST_SELECTOR.length());
    }
    return hostMatcher + " " + selector;
  }

  private static int findNextTopLevelDelimiter(String css, int from) {
    char quote = 0;
    int parens = 0;
    for (int i = from; i < css.length(); i++) {
      char c = css.charAt(i);
      if (quote != 0) {
        if (c == '\\' && i + 1 < css.length()) {
          i++;
        } else if (c == quote) {
          quote = 0;
        }
        continue;
      }
      if (c == '"' || c == '\'') {
        quote = c;
      } else if (c == '(') {
        parens++;
      } else if (c == ')' && parens > 0) {
        parens--;
      } else if (parens == 0 && (c == '{' || c == ';')) {
        return i;
      }
    }
    return -1;
  }

  private static int findMatchingBrace(String css, int openIndex) {
    char quote = 0;
    int depth = 0;
    for (int i = openIndex; i < css.length(); i++) {
      char c = css.charAt(i);
      if (quote != 0) {
        if (c == '\\' && i + 1 < css.length()) {
          i++;
        } else if (c == quote) {
          quote = 0;
        }
        continue;
      }
      if (c == '"' || c == '\'') {
        quote = c;
      } else if (c == '{') {
        depth++;
      } else if (c == '}') {
        depth--;
        if (depth == 0) {
          return i;
        }
      }
    }
    return -1;
  }

  private static List<String> splitTopLevelCommas(String selectorList) {
    List<String> parts = new ArrayList<>();
    char quote = 0;
    int parens = 0;
    int brackets = 0;
    int start = 0;
    for (int i = 0; i < selectorList.length(); i++) {
      char c = selectorList.charAt(i);
      if (quote != 0) {
        if (c == '\\' && i + 1 < selectorList.length()) {
          i++;
        } else if (c == quote) {
          quote = 0;
        }
        continue;
      }
      if (c == '"' || c == '\'') {
        quote = c;
      } else if (c == '(') {
        parens++;
      } else if (c == ')' && parens > 0) {
        parens--;
      } else if (c == '[') {
        brackets++;
      } else if (c == ']' && brackets > 0) {
        brackets--;
      } else if (c == ',' && parens == 0 && brackets == 0) {
        parts.add(selectorList.substring(start, i));
        start = i + 1;
      }
    }
    parts.add(selectorList.substring(start));
    return parts;
  }

  /**
   * Shadow DOM 内联样式改写期间附加到宿主选择器的主题作用域约束。
   */
  private enum ThemeScope {
    /**
     * 无额外主题条件。
     */
    NONE,
    /**
     * 显式切换为深色主题时生效。
     */
    EXPLICIT_DARK,
    /**
     * 显式切换为浅色主题时生效。
     */
    EXPLICIT_LIGHT,
    /**
     * 系统深色偏好且未手动锁定浅色主题时生效。
     */
    NOT_LIGHT,
    /**
     * 系统浅色偏好且未手动锁定深色主题时生效。
     */
    NOT_DARK
  }
}
