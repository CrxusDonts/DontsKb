package com.donts.backend.blog.application.render;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.jsoup.nodes.Attribute;
import org.jsoup.nodes.Comment;
import org.jsoup.nodes.DataNode;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;

/**
 * 严格白名单静态 HTML/SVG 内联构建器。
 *
 * <p>仅接受无脚本、无事件处理器、无外部网络资源、无自定义 CSP/link 且体积受控的静态作品，
 * 并将其样式改写为声明式 Shadow DOM 作用域（同步支持系统与博客手动明暗主题切换）。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class BlogStaticHtmlInline {
  private static final int MAX_STATIC_INLINE_BYTES = 512 * 1024;
  private static final String TAG_STYLE = "style";
  private static final String TAG_META = "meta";
  private static final String TAG_TITLE = "title";
  private static final String TAG_DIV = "div";
  private static final String TAG_SVG = "svg";
  private static final String TAG_TEXT_PATH = "textpath";
  private static final String ATTR_CLASS = "class";
  private static final String ATTR_HREF = "href";
  private static final String ATTR_XLINK_HREF = "xlink:href";
  private static final String ATTR_VIEW_BOX = "viewBox";
  private static final String HOST_SELECTOR = ":host";

  private static final Pattern CSS_URL =
      Pattern.compile(
          "/\\*.*?(?:\\*/|\\z)|(?:url\\(\\s*|@import\\s+(?=[\"']))(?:\"([^\"]*)\"|'([^']*)'|([^\\s)\"';]+))|\"[^\"]*\"|'[^']*'",
          Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
  private static final Pattern VALID_ATTR_NAME = Pattern.compile("^[A-Za-z_][A-Za-z0-9_.:-]*$");
  private static final Pattern FRAGMENT_HREF = Pattern.compile("^#[A-Za-z0-9_.:-]+$");
  private static final Pattern UNSAFE_PROTOCOL =
      Pattern.compile("(?:javascript|vbscript|data)\\s*:", Pattern.CASE_INSENSITIVE);
  private static final Pattern UNSAFE_CSS =
      Pattern.compile(
          "@import|</style|</template|expression\\s*\\(|-moz-binding|behavior\\s*:",
          Pattern.CASE_INSENSITIVE);
  private static final Pattern CSS_COMMENT = Pattern.compile("/\\*.*?\\*/", Pattern.DOTALL);
  private static final Pattern MEDIA_PREFERS_DARK =
      Pattern.compile(
          "^@media\\s*\\(\\s*prefers-color-scheme\\s*:\\s*dark\\s*\\)$", Pattern.CASE_INSENSITIVE);
  private static final Pattern MEDIA_PREFERS_LIGHT =
      Pattern.compile(
          "^@media\\s*\\(\\s*prefers-color-scheme\\s*:\\s*light\\s*\\)$", Pattern.CASE_INSENSITIVE);
  private static final Pattern VIEW_BOX =
      Pattern.compile(
          "^\\s*[-+]?\\d*\\.?\\d+\\s+[-+]?\\d*\\.?\\d+\\s+(\\d*\\.?\\d+)\\s+(\\d*\\.?\\d+)\\s*$");
  private static final Pattern SELECTOR_ROOT = Pattern.compile("(?<![\\w-]):root(?![\\w-])");
  private static final Pattern SELECTOR_HTML = Pattern.compile("(?<![.#\\w:-])html(?![\\w-])");
  private static final Pattern SELECTOR_BODY = Pattern.compile("(?<![.#\\w:-])body(?![\\w-])");

  private static final Set<String> SAFE_HEAD_TAGS = Set.of(TAG_META, TAG_TITLE, TAG_STYLE);
  private static final Set<String> SAFE_HTML_TAGS =
      Set.of(
          TAG_DIV,
          "span",
          "p",
          "section",
          "article",
          "header",
          "footer",
          "main",
          "figure",
          "figcaption",
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "ul",
          "ol",
          "li",
          "dl",
          "dt",
          "dd",
          "table",
          "thead",
          "tbody",
          "tfoot",
          "tr",
          "th",
          "td",
          "caption",
          "colgroup",
          "col",
          "strong",
          "em",
          "b",
          "i",
          "small",
          "code",
          "pre",
          "br",
          "hr",
          "sub",
          "sup",
          "mark",
          TAG_STYLE);
  private static final Set<String> SAFE_SVG_TAGS =
      Set.of(
          TAG_SVG,
          "g",
          "defs",
          TAG_TITLE,
          "desc",
          "symbol",
          "use",
          "rect",
          "circle",
          "ellipse",
          "line",
          "polyline",
          "polygon",
          "path",
          "text",
          "tspan",
          TAG_TEXT_PATH,
          "lineargradient",
          "radialgradient",
          "stop",
          "pattern",
          "clippath",
          "mask",
          "marker",
          "filter",
          "fegaussianblur",
          "fedropshadow",
          "feoffset",
          "feblend",
          "fecolormatrix",
          "fecomponenttransfer",
          "fefuncr",
          "fefuncg",
          "fefuncb",
          "fefunca",
          "fecomposite",
          "feflood",
          "femerge",
          "femergenode");
  private static final Map<String, String> SVG_TAG_CASE =
      Map.ofEntries(
          Map.entry(TAG_TEXT_PATH, "textPath"),
          Map.entry("lineargradient", "linearGradient"),
          Map.entry("radialgradient", "radialGradient"),
          Map.entry("clippath", "clipPath"),
          Map.entry("fegaussianblur", "feGaussianBlur"),
          Map.entry("fedropshadow", "feDropShadow"),
          Map.entry("feoffset", "feOffset"),
          Map.entry("feblend", "feBlend"),
          Map.entry("fecolormatrix", "feColorMatrix"),
          Map.entry("fecomponenttransfer", "feComponentTransfer"),
          Map.entry("fefuncr", "feFuncR"),
          Map.entry("fefuncg", "feFuncG"),
          Map.entry("fefuncb", "feFuncB"),
          Map.entry("fefunca", "feFuncA"),
          Map.entry("fecomposite", "feComposite"),
          Map.entry("feflood", "feFlood"),
          Map.entry("femerge", "feMerge"),
          Map.entry("femergenode", "feMergeNode"));
  private static final Map<String, String> SVG_ATTR_CASE =
      Map.ofEntries(
          Map.entry("viewbox", ATTR_VIEW_BOX),
          Map.entry("preserveaspectratio", "preserveAspectRatio"),
          Map.entry("gradientunits", "gradientUnits"),
          Map.entry("gradienttransform", "gradientTransform"),
          Map.entry("patternunits", "patternUnits"),
          Map.entry("patterntransform", "patternTransform"),
          Map.entry("patterncontentunits", "patternContentUnits"),
          Map.entry("clippathunits", "clipPathUnits"),
          Map.entry("maskunits", "maskUnits"),
          Map.entry("maskcontentunits", "maskContentUnits"),
          Map.entry("filterunits", "filterUnits"),
          Map.entry("primitiveunits", "primitiveUnits"),
          Map.entry("markerwidth", "markerWidth"),
          Map.entry("markerheight", "markerHeight"),
          Map.entry("markerunits", "markerUnits"),
          Map.entry("refx", "refX"),
          Map.entry("refy", "refY"),
          Map.entry("stddeviation", "stdDeviation"),
          Map.entry("startoffset", "startOffset"),
          Map.entry("textlength", "textLength"),
          Map.entry("lengthadjust", "lengthAdjust"),
          Map.entry("spreadmethod", "spreadMethod"),
          Map.entry("basefrequency", "baseFrequency"),
          Map.entry("numoctaves", "numOctaves"),
          Map.entry("stitchtiles", "stitchTiles"),
          Map.entry("surfacescale", "surfaceScale"),
          Map.entry("specularconstant", "specularConstant"),
          Map.entry("specularexponent", "specularExponent"),
          Map.entry("kernelmatrix", "kernelMatrix"),
          Map.entry("edgemode", "edgeMode"),
          Map.entry("tablevalues", "tableValues"));
  private static final Set<String> HREF_ALLOWED_TAGS = Set.of("use", TAG_TEXT_PATH);
  private static final Set<String> FORBIDDEN_ATTRS =
      Set.of("srcdoc", "formaction", "action", "ping", "xlink:actuate", "xlink:show");
  private static final String INLINE_HOST_BASE_CSS =
      ":host{display:block;width:100%;overflow:hidden;border-radius:12px;color-scheme:light dark;}"
          + ".html-work-doc,.html-work-body{width:100%;max-width:100%;box-sizing:border-box;}";
  private static final String INLINE_RESPONSIVE_SVG_CSS =
      "svg[viewBox]{width:100%;max-width:100%;min-width:0 !important;height:auto;display:block;}";

  record Spec(
      String scopedCss, List<Node> bodyNodes, Integer naturalWidth, Integer naturalHeight) {}

  static Spec tryBuild(Document document, int sourceBytes) {
    if (sourceBytes > MAX_STATIC_INLINE_BYTES || document.body() == null) {
      return null;
    }
    StringBuilder rawCss = new StringBuilder();
    if (!collectSafeHeadCss(document, rawCss)) {
      return null;
    }
    BodyScan scan = scanSafeBody(document.body(), rawCss);
    if (scan == null
        || document.body().outerHtml().toLowerCase(Locale.ROOT).contains("</template")) {
      return null;
    }
    String scopedAuthorCss = scopeCssForShadowDom(rawCss.toString());
    if (scopedAuthorCss == null) {
      return null;
    }
    StringBuilder fullCss =
        new StringBuilder(INLINE_HOST_BASE_CSS).append('\n').append(scopedAuthorCss);
    if (scan.hasResponsiveSvg()) {
      fullCss.append('\n').append(INLINE_RESPONSIVE_SVG_CSS);
    }
    List<Node> bodyNodes = copyBodyNodesWithoutStyles(document.body());
    if (bodyNodes.isEmpty()) {
      return null;
    }
    return new Spec(
        fullCss.toString(), List.copyOf(bodyNodes), scan.naturalWidth(), scan.naturalHeight());
  }

  static void appendToFigure(
      org.w3c.dom.Element figure, Spec spec, String title, boolean lockedHeight) {
    org.w3c.dom.Document dom = figure.getOwnerDocument();
    org.w3c.dom.Element host = dom.createElement(TAG_DIV);
    host.setAttribute(ATTR_CLASS, "html-work-inline");
    host.setAttribute("role", "group");
    host.setAttribute("data-html-work-title", title);
    host.setAttribute("aria-label", title);
    if (spec.naturalWidth() != null && spec.naturalHeight() != null) {
      host.setAttribute("data-natural-width", String.valueOf(spec.naturalWidth()));
      host.setAttribute("data-natural-height", String.valueOf(spec.naturalHeight()));
    }
    if (lockedHeight) {
      host.setAttribute(TAG_STYLE, "flex:1 1 0;min-height:0;");
    }

    org.w3c.dom.Element template = dom.createElement("template");
    template.setAttribute("shadowrootmode", "open");
    org.w3c.dom.Element styleEl = dom.createElement(TAG_STYLE);
    styleEl.appendChild(dom.createTextNode(spec.scopedCss()));
    template.appendChild(styleEl);

    org.w3c.dom.Element docWrap = dom.createElement(TAG_DIV);
    docWrap.setAttribute(ATTR_CLASS, "html-work-doc");
    org.w3c.dom.Element bodyWrap = dom.createElement(TAG_DIV);
    bodyWrap.setAttribute(ATTR_CLASS, "html-work-body");
    for (Node child : spec.bodyNodes()) {
      appendDomNode(dom, bodyWrap, child);
    }
    docWrap.appendChild(bodyWrap);
    template.appendChild(docWrap);
    host.appendChild(template);
    figure.appendChild(host);
  }

  static String scopeCssForShadowDom(String rawCss) {
    if (!isSafeInlineCss(rawCss)) {
      return null;
    }
    String stripped = CSS_COMMENT.matcher(rawCss).replaceAll("");
    StringBuilder out = new StringBuilder();
    return rewriteCssBlock(stripped, out, ThemeScope.NONE) ? out.toString() : null;
  }

  private static boolean collectSafeHeadCss(Document document, StringBuilder rawCss) {
    if (document.head() == null) {
      return true;
    }
    for (Element child : document.head().children()) {
      String tag = child.normalName();
      if (!SAFE_HEAD_TAGS.contains(tag)) {
        return false;
      }
      if (TAG_META.equals(tag) && child.hasAttr("http-equiv")) {
        return false;
      }
      if (TAG_STYLE.equals(tag)) {
        String css = child.data();
        if (!isSafeInlineCss(css)) {
          return false;
        }
        rawCss.append(css).append('\n');
      }
    }
    return true;
  }

  private static BodyScan scanSafeBody(Element body, StringBuilder rawCss) {
    if (body.children().isEmpty() || !hasOnlySafeAttributes(body, "body")) {
      return null;
    }
    boolean hasResponsiveSvg = false;
    Integer naturalWidth = null;
    Integer naturalHeight = null;
    for (Element element : body.getAllElements()) {
      if (element == body) {
        continue;
      }
      String tag = element.normalName();
      if ((!SAFE_HTML_TAGS.contains(tag) && !SAFE_SVG_TAGS.contains(tag))
          || !hasOnlySafeAttributes(element, tag)) {
        return null;
      }
      if (TAG_STYLE.equals(tag)) {
        String css = element.data();
        if (!isSafeInlineCss(css)) {
          return null;
        }
        rawCss.append(css).append('\n');
      }
      if (TAG_SVG.equals(tag) && element.hasAttr(ATTR_VIEW_BOX)) {
        hasResponsiveSvg = true;
        if (naturalWidth == null) {
          int[] parsed = parseViewBoxSize(element.attr(ATTR_VIEW_BOX));
          if (parsed != null) {
            naturalWidth = parsed[0];
            naturalHeight = parsed[1];
          }
        }
      }
    }
    return new BodyScan(hasResponsiveSvg, naturalWidth, naturalHeight);
  }

  private static int[] parseViewBoxSize(String viewBox) {
    Matcher vb = VIEW_BOX.matcher(viewBox);
    if (!vb.matches()) {
      return null;
    }
    double w = Double.parseDouble(vb.group(1));
    double h = Double.parseDouble(vb.group(2));
    if (!Double.isFinite(w) || !Double.isFinite(h) || w <= 0 || h <= 0) {
      return null;
    }
    return new int[] {(int) Math.ceil(w), (int) Math.ceil(h)};
  }

  private static List<Node> copyBodyNodesWithoutStyles(Element body) {
    List<Node> bodyNodes = new ArrayList<>();
    for (Node child : body.childNodes()) {
      if (child instanceof Element el && TAG_STYLE.equals(el.normalName())) {
        continue;
      }
      bodyNodes.add(child.clone());
    }
    return bodyNodes;
  }

  private static boolean hasOnlySafeAttributes(Element element, String tag) {
    for (Attribute attr : element.attributes()) {
      if (!isSafeAttribute(attr.getKey().trim(), attr.getValue(), tag)) {
        return false;
      }
    }
    return true;
  }

  private static boolean isSafeAttribute(String key, String value, String tag) {
    String lowerKey = key.toLowerCase(Locale.ROOT);
    if (!VALID_ATTR_NAME.matcher(key).matches()
        || lowerKey.startsWith("on")
        || FORBIDDEN_ATTRS.contains(lowerKey)
        || "src".equals(lowerKey)
        || "srcset".equals(lowerKey)
        || "poster".equals(lowerKey)) {
      return false;
    }
    if (ATTR_HREF.equals(lowerKey) || ATTR_XLINK_HREF.equals(lowerKey)) {
      return HREF_ALLOWED_TAGS.contains(tag) && FRAGMENT_HREF.matcher(value.trim()).matches();
    }
    if (TAG_STYLE.equals(lowerKey)) {
      return isSafeInlineCss(value);
    }
    return !UNSAFE_PROTOCOL.matcher(value).find()
        && !value.toLowerCase(Locale.ROOT).contains("</template");
  }

  private static boolean isSafeInlineCss(String css) {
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

  private static void appendDomNode(
      org.w3c.dom.Document dom, org.w3c.dom.Node parent, Node source) {
    if (source instanceof TextNode text) {
      parent.appendChild(dom.createTextNode(text.getWholeText()));
      return;
    }
    if (source instanceof Comment
        || source instanceof DataNode
        || !(source instanceof Element el)) {
      return;
    }
    String lowerTag = el.normalName();
    org.w3c.dom.Element target = dom.createElement(SVG_TAG_CASE.getOrDefault(lowerTag, lowerTag));
    for (Attribute attr : el.attributes()) {
      String trimmedKey = attr.getKey().trim();
      String lowerKey = trimmedKey.toLowerCase(Locale.ROOT);
      String attrName =
          ATTR_XLINK_HREF.equals(lowerKey)
              ? ATTR_HREF
              : SVG_ATTR_CASE.getOrDefault(lowerKey, trimmedKey);
      target.setAttribute(attrName, attr.getValue());
    }
    for (Node child : el.childNodes()) {
      appendDomNode(dom, target, child);
    }
    parent.appendChild(target);
  }

  private enum ThemeScope {
    NONE,
    EXPLICIT_DARK,
    EXPLICIT_LIGHT,
    NOT_LIGHT,
    NOT_DARK
  }

  private record BodyScan(boolean hasResponsiveSvg, Integer naturalWidth, Integer naturalHeight) {}
}
