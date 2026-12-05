package com.donts.backend.blog.application.render;

import static com.donts.backend.blog.application.render.BlogStaticHtmlAllowlist.ATTR_VIEW_BOX;
import static com.donts.backend.blog.application.render.BlogStaticHtmlAllowlist.TAG_DIV;
import static com.donts.backend.blog.application.render.BlogStaticHtmlAllowlist.TAG_META;
import static com.donts.backend.blog.application.render.BlogStaticHtmlAllowlist.TAG_STYLE;
import static com.donts.backend.blog.application.render.BlogStaticHtmlAllowlist.TAG_SVG;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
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
  /**
   * 允许直接以声明式 Shadow DOM 内联的静态 HTML 源字节上限（512 KiB）。
   */
  private static final int MAX_STATIC_INLINE_BYTES = 512 * 1024;

  /**
   * HTML class 属性名。
   */
  private static final String ATTR_CLASS = "class";

  /**
   * 解析 SVG {@code viewBox} 宽高的四元组正则。
   */
  private static final Pattern VIEW_BOX =
      Pattern.compile(
          "^\\s*[-+]?\\d*\\.?\\d+\\s+[-+]?\\d*\\.?\\d+\\s+(\\d*\\.?\\d+)\\s+(\\d*\\.?\\d+)\\s*$");

  /**
   * 声明式 Shadow DOM 宿主与包装容器的基础样式。
   */
  private static final String INLINE_HOST_BASE_CSS =
      ":host{display:block;width:100%;overflow:hidden;border-radius:12px;color-scheme:light dark;}"
          + ".html-work-doc,.html-work-body{width:100%;max-width:100%;box-sizing:border-box;}";

  /**
   * 含 {@code viewBox} 的响应式 SVG 自适应缩放样式。
   */
  private static final String INLINE_RESPONSIVE_SVG_CSS =
      "svg[viewBox]{width:100%;max-width:100%;min-width:0 !important;height:auto;display:block;}";

  /**
   * 通过安全白名单校验的静态内联构建规格。
   *
   * @param scopedCss     已改写为 Shadow DOM 作用域的完整 CSS
   * @param bodyNodes     剥离内联 {@code <style>} 后的正文 DOM 节点列表
   * @param naturalWidth  首个有效 SVG {@code viewBox} 的自然宽度，缺失时为空
   * @param naturalHeight 首个有效 SVG {@code viewBox} 的自然高度，缺失时为空
   */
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
    String scopedAuthorCss = BlogStaticCssScoper.scopeForShadowDom(rawCss.toString());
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

  private static boolean collectSafeHeadCss(Document document, StringBuilder rawCss) {
    if (document.head() == null) {
      return true;
    }
    for (Element child : document.head().children()) {
      String tag = child.normalName();
      if (!BlogStaticHtmlAllowlist.isSafeHeadTag(tag)) {
        return false;
      }
      if (TAG_META.equals(tag) && child.hasAttr("http-equiv")) {
        return false;
      }
      if (TAG_STYLE.equals(tag)) {
        String css = child.data();
        if (!BlogStaticCssScoper.isSafeInlineCss(css)) {
          return false;
        }
        rawCss.append(css).append('\n');
      }
    }
    return true;
  }

  private static BodyScan scanSafeBody(Element body, StringBuilder rawCss) {
    if (body.children().isEmpty() || !BlogStaticHtmlAllowlist.hasOnlySafeAttributes(body, "body")) {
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
      if (!BlogStaticHtmlAllowlist.isSafeBodyTag(tag)
          || !BlogStaticHtmlAllowlist.hasOnlySafeAttributes(element, tag)) {
        return null;
      }
      if (TAG_STYLE.equals(tag)) {
        String css = element.data();
        if (!BlogStaticCssScoper.isSafeInlineCss(css)) {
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
    org.w3c.dom.Element target =
        dom.createElement(BlogStaticHtmlAllowlist.canonicalSvgTag(lowerTag));
    for (Attribute attr : el.attributes()) {
      String trimmedKey = attr.getKey().trim();
      String lowerKey = trimmedKey.toLowerCase(Locale.ROOT);
      String attrName = BlogStaticHtmlAllowlist.canonicalSvgAttribute(trimmedKey, lowerKey);
      target.setAttribute(attrName, attr.getValue());
    }
    for (Node child : el.childNodes()) {
      appendDomNode(dom, target, child);
    }
    parent.appendChild(target);
  }

  /**
   * 静态正文扫描摘要，记录是否存在响应式 SVG 及其自然宽高。
   *
   * @param hasResponsiveSvg 是否存在带 {@code viewBox} 的 SVG 节点
   * @param naturalWidth     首个有效 SVG 的自然宽度，缺失时为空
   * @param naturalHeight    首个有效 SVG 的自然高度，缺失时为空
   */
  private record BodyScan(boolean hasResponsiveSvg, Integer naturalWidth, Integer naturalHeight) {}
}
