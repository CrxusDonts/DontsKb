package com.donts.backend.blog.application.render;

import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.jsoup.nodes.Attribute;
import org.jsoup.nodes.Element;

/**
 * 静态 HTML/SVG 内联作品的标签、属性安全白名单与 SVG 大小写还原表。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class BlogStaticHtmlAllowlist {
  /**
   * 内联样式标签与属性名。
   */
  static final String TAG_STYLE = "style";

  /**
   * 文档头元信息标签名。
   */
  static final String TAG_META = "meta";

  /**
   * 标题元素标签名。
   */
  private static final String TAG_TITLE = "title";

  /**
   * 通用容器标签名。
   */
  static final String TAG_DIV = "div";

  /**
   * SVG 根元素标签名。
   */
  static final String TAG_SVG = "svg";

  /**
   * SVG textPath 标签小写名。
   */
  private static final String TAG_TEXT_PATH = "textpath";

  /**
   * 链接目标属性名。
   */
  private static final String ATTR_HREF = "href";

  /**
   * 旧版 SVG 命名空间链接目标属性名。
   */
  private static final String ATTR_XLINK_HREF = "xlink:href";

  /**
   * SVG 视口属性标准驼峰名。
   */
  static final String ATTR_VIEW_BOX = "viewBox";

  /**
   * 合法 HTML/SVG 属性名正则。
   */
  private static final Pattern VALID_ATTR_NAME = Pattern.compile("^[A-Za-z_][A-Za-z0-9_.:-]*$");

  /**
   * 允许 SVG 内部引用的纯片段锚点正则。
   */
  private static final Pattern FRAGMENT_HREF = Pattern.compile("^#[A-Za-z0-9_.:-]+$");

  /**
   * 禁止出现在任意属性值中的脚本或数据 URI 协议模式。
   */
  private static final Pattern UNSAFE_PROTOCOL =
      Pattern.compile("(?:javascript|vbscript|data)\\s*:", Pattern.CASE_INSENSITIVE);

  /**
   * 允许出现在静态作品 {@code <head>} 中的安全标签集合。
   */
  private static final Set<String> SAFE_HEAD_TAGS = Set.of(TAG_META, TAG_TITLE, TAG_STYLE);

  /**
   * 允许出现在静态作品 {@code <body>} 中的纯展示 HTML 标签集合。
   */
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

  /**
   * 允许出现在静态作品中的纯矢量 SVG 标签小写集合。
   */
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

  /**
   * HTML 解析器小写化后需还原为驼峰写法的 SVG 标签映射。
   */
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

  /**
   * HTML 解析器小写化后需还原为驼峰写法的 SVG 属性映射。
   */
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

  /**
   * 仅允许携带纯片段 {@code href} / {@code xlink:href} 的 SVG 标签集合。
   */
  private static final Set<String> HREF_ALLOWED_TAGS = Set.of("use", TAG_TEXT_PATH);

  /**
   * 禁止出现在任意静态内联元素上的外链、表单或行为属性集合。
   */
  private static final Set<String> FORBIDDEN_ATTRS =
      Set.of(
          "srcdoc",
          "formaction",
          "action",
          "ping",
          "xlink:actuate",
          "xlink:show",
          "src",
          "srcset",
          "poster");

  static boolean isSafeHeadTag(String tag) {
    return SAFE_HEAD_TAGS.contains(tag);
  }

  static boolean isSafeBodyTag(String tag) {
    return SAFE_HTML_TAGS.contains(tag) || SAFE_SVG_TAGS.contains(tag);
  }

  static boolean hasOnlySafeAttributes(Element element, String tag) {
    for (Attribute attr : element.attributes()) {
      if (!isSafeAttribute(attr.getKey().trim(), attr.getValue(), tag)) {
        return false;
      }
    }
    return true;
  }

  static boolean isSafeAttribute(String key, String value, String tag) {
    String lowerKey = key.toLowerCase(Locale.ROOT);
    if (!VALID_ATTR_NAME.matcher(key).matches()
        || lowerKey.startsWith("on")
        || FORBIDDEN_ATTRS.contains(lowerKey)) {
      return false;
    }
    if (ATTR_HREF.equals(lowerKey) || ATTR_XLINK_HREF.equals(lowerKey)) {
      return HREF_ALLOWED_TAGS.contains(tag) && FRAGMENT_HREF.matcher(value.trim()).matches();
    }
    if (TAG_STYLE.equals(lowerKey)) {
      return BlogStaticCssScoper.isSafeInlineCss(value);
    }
    return !UNSAFE_PROTOCOL.matcher(value).find()
        && !value.toLowerCase(Locale.ROOT).contains("</template");
  }

  static String canonicalSvgTag(String lowerTag) {
    return SVG_TAG_CASE.getOrDefault(lowerTag, lowerTag);
  }

  static String canonicalSvgAttribute(String trimmedKey, String lowerKey) {
    if (ATTR_XLINK_HREF.equals(lowerKey)) {
      return ATTR_HREF;
    }
    return SVG_ATTR_CASE.getOrDefault(lowerKey, trimmedKey);
  }
}
