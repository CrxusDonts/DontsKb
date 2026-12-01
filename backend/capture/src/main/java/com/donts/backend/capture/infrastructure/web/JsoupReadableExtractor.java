package com.donts.backend.capture.infrastructure.web;

import com.donts.backend.capture.application.snapshot.port.WebPageExtractor;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.snapshot.model.ExtractedWebPage;
import com.donts.backend.capture.domain.snapshot.model.PublicWebTarget;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import com.donts.backend.common.json.JsonUtils;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.parser.Parser;
import org.jsoup.select.Elements;
import org.springframework.stereotype.Component;

/**
 * 纯本地 HTML 解析与 Readability 主文打分、Markdown 转换器。
 */
@Component
public class JsoupReadableExtractor implements WebPageExtractor {
  /**
   * 限制 HTML DOM 嵌套深度，防止极端嵌套文档耗尽栈空间。
   */
  private static final int MAX_HTML_DEPTH = 100;

  /**
   * 正文标题最大码点预算。
   */
  private static final int MAX_TITLE_POINTS = 300;

  /**
   * 摘要最大码点预算。
   */
  private static final int MAX_DESCRIPTION_POINTS = 2000;

  /**
   * 站点名与作者字段最大码点预算。
   */
  private static final int MAX_LABEL_POINTS = 200;

  /**
   * 非正文噪音标签选择器。
   */
  private static final String NOISE_SELECTOR =
      "script,style,noscript,iframe,object,embed,form,input,button,select,textarea,"
          + "nav,footer,aside,dialog,template,svg,canvas";

  /**
   * 常见正文字段/类名权重模式。
   */
  private static final Pattern POSITIVE_PATTERN =
      Pattern.compile(
          "article|content|entry|post|story|main|markdown|prose|body|text",
          Pattern.CASE_INSENSITIVE);

  /**
   * 常见导航/评论/推荐/横幅等噪音类名模式。
   */
  private static final Pattern NEGATIVE_PATTERN =
      Pattern.compile(
          "nav|sidebar|footer|comment|share|promo|related|breadcrumb|cookie|banner|popup|menu|toc|ad-",
          Pattern.CASE_INSENSITIVE);

  /**
   * 常见 HTTP Content-Type charset 匹配模式。
   */
  private static final Pattern CHARSET_PATTERN =
      Pattern.compile("charset=([^;\\s\"]+)", Pattern.CASE_INSENSITIVE);

  /**
   * 常用 HTML 属性与标签常量。
   */
  private static final String ATTR_PROPERTY = "property";

  /**
   * Meta 名称属性常量。
   */
  private static final String ATTR_NAME = "name";

  /**
   * 空白压缩正则常量。
   */
  private static final String WHITESPACE_REGEX = "\\s+";

  /**
   * 文章正文容器标签名。
   */
  private static final String TAG_ARTICLE = "article";

  /**
   * 主内容区域标签名。
   */
  private static final String TAG_MAIN = "main";

  /**
   * 超链接标签名。
   */
  private static final String TAG_A = "a";

  /**
   * 无序列表标签名。
   */
  private static final String TAG_UL = "ul";

  /**
   * 有序列表标签名。
   */
  private static final String TAG_OL = "ol";

  /**
   * 图片标签名。
   */
  private static final String TAG_IMG = "img";

  /**
   * 需要作为候选评估的正文容器标签。
   */
  private static final Set<String> CANDIDATE_TAGS = Set.of(TAG_ARTICLE, TAG_MAIN, "section", "div");

  /**
   * 标题元素标签集合。
   */
  private static final Set<String> HEADING_TAGS = Set.of("h1", "h2", "h3", "h4", "h5", "h6");

  @Override
  public ExtractedWebPage extract(byte[] bytes, String contentType, URI source) {
    if (bytes == null || bytes.length == 0) {
      throw new SnapshotFailure(SnapshotError.PARSE_ERROR);
    }
    Document document;
    try {
      String charset = extractCharset(contentType);
      document =
          Jsoup.parse(
              new ByteArrayInputStream(bytes),
              charset,
              source.toString(),
              Parser.htmlParser().setMaxDepth(MAX_HTML_DEPTH));
    } catch (IOException | RuntimeException _) {
      throw new SnapshotFailure(SnapshotError.PARSE_ERROR);
    }

    JsonLdMetadata jsonLd = extractJsonLd(document);
    String title =
        firstBounded(
            MAX_TITLE_POINTS,
            metaContent(document, ATTR_PROPERTY, "og:title"),
            metaContent(document, ATTR_NAME, "twitter:title"),
            jsonLd.headline(),
            firstHeadingText(document),
            document.title());
    String description =
        firstBounded(
            MAX_DESCRIPTION_POINTS,
            metaContent(document, ATTR_PROPERTY, "og:description"),
            metaContent(document, ATTR_NAME, "twitter:description"),
            metaContent(document, ATTR_NAME, "description"),
            jsonLd.description());
    String siteName =
        firstBounded(
            MAX_LABEL_POINTS,
            metaContent(document, ATTR_PROPERTY, "og:site_name"),
            metaContent(document, ATTR_NAME, "application-name"),
            jsonLd.publisherName(),
            PublicWebTarget.host(source));
    String author =
        firstBounded(
            MAX_LABEL_POINTS,
            metaContent(document, ATTR_NAME, "author"),
            metaContent(document, ATTR_PROPERTY, "article:author"),
            jsonLd.authorName(),
            firstRelAuthor(document));
    String canonicalUrl =
        resolveSafePublicUrl(
            source,
            firstNonBlank(
                attrValue(document.selectFirst("link[rel=canonical]"), "href"),
                metaContent(document, ATTR_PROPERTY, "og:url")));
    String coverImageUrl =
        resolveFirstSafePublicUrl(
            source,
            metaContent(document, ATTR_PROPERTY, "og:image:secure_url"),
            metaContent(document, ATTR_PROPERTY, "og:image"),
            metaContent(document, ATTR_NAME, "twitter:image"),
            metaContent(document, ATTR_NAME, "twitter:image:src"),
            jsonLd.imageUrl());

    String readableMarkdown = extractMarkdown(document, title);

    ExtractedWebPage.ExtractedWebPageBuilder builder = ExtractedWebPage.builder();
    builder.title(title);
    builder.description(description);
    builder.siteName(siteName);
    builder.author(author);
    builder.coverImageUrl(coverImageUrl);
    builder.canonicalUrl(canonicalUrl);
    builder.readableMarkdown(readableMarkdown);
    return builder.build();
  }

  private static String extractMarkdown(Document document, String pageTitle) {
    Element body = document.body();
    if (body == null) {
      return null;
    }
    Element workingBody = body.clone();
    workingBody.select(NOISE_SELECTOR).remove();
    stripLikelyNoiseContainers(workingBody);

    Element mainContainer = pickBestContainer(workingBody);
    MarkdownRenderer renderer = new MarkdownRenderer(pageTitle);
    renderer.renderChildren(mainContainer);
    String rendered = renderer.finish();
    return rendered.isEmpty() ? null : rendered;
  }

  private static void stripLikelyNoiseContainers(Element root) {
    List<Element> toRemove = new ArrayList<>();
    for (Element element : root.select("div,section")) {
      String marker = element.id() + " " + element.className();
      if (!NEGATIVE_PATTERN.matcher(marker).find() || POSITIVE_PATTERN.matcher(marker).find()) {
        continue;
      }
      if (element.selectFirst(TAG_ARTICLE) != null) {
        continue;
      }
      int textLen = element.text().strip().length();
      int linkLen = element.select(TAG_A).text().strip().length();
      if (textLen < 300 || linkLen * 2 >= textLen) {
        toRemove.add(element);
      }
    }
    for (Element element : toRemove) {
      element.remove();
    }
  }

  private static Element pickBestContainer(Element root) {
    Element best = root;
    double bestScore = scoreElement(root) * 0.6;
    for (Element candidate : root.getAllElements()) {
      if (!CANDIDATE_TAGS.contains(candidate.normalName())) {
        continue;
      }
      double score = scoreElement(candidate);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  }

  private static double scoreElement(Element element) {
    String tag = element.normalName();
    double score =
        switch (tag) {
          case TAG_ARTICLE -> 40.0;
          case TAG_MAIN -> 30.0;
          case "section" -> 8.0;
          default -> 0.0;
        };
    if (TAG_MAIN.equalsIgnoreCase(element.attr("role"))) {
      score += 25.0;
    }
    String marker = element.id() + " " + element.className();
    if (POSITIVE_PATTERN.matcher(marker).find()) {
      score += 18.0;
    }
    if (NEGATIVE_PATTERN.matcher(marker).find()) {
      score -= 25.0;
    }

    int paragraphText = 0;
    int punctuationCount = 0;
    for (Element paragraph : element.select("p,li,blockquote,pre")) {
      String text = paragraph.text().strip();
      if (text.length() >= 20) {
        paragraphText += text.length();
        punctuationCount += countPunctuation(text);
      }
    }
    int totalText = element.text().strip().length();
    int linkText = element.select(TAG_A).text().strip().length();
    double linkRatio = totalText == 0 ? 1.0 : (double) linkText / (double) totalText;

    score += Math.min(200.0, paragraphText / 25.0);
    score += Math.min(60.0, punctuationCount * 2.0);
    score -= linkRatio * 60.0;
    return score;
  }

  private static int countPunctuation(String text) {
    int count = 0;
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c == ',' || c == '.' || c == '，' || c == '。' || c == '；') {
        count++;
      }
    }
    return count;
  }

  private static JsonLdMetadata extractJsonLd(Document document) {
    for (Element script : document.select("script[type=application/ld+json]")) {
      String raw = script.data();
      if (raw == null || raw.isBlank()) {
        continue;
      }
      try {
        Object parsed = JsonUtils.fromJson(raw, Object.class);
        JsonLdMetadata found = inspectJsonLdNode(parsed);
        if (!found.isEmpty()) {
          return found;
        }
      } catch (RuntimeException _) {
        // 网页内嵌 JSON-LD 可能非严格格式，解析失败静默降级为 meta 提取
      }
    }
    return JsonLdMetadata.EMPTY;
  }

  @SuppressWarnings("unchecked")
  private static JsonLdMetadata inspectJsonLdNode(Object node) {
    if (node instanceof List<?> list) {
      for (Object item : list) {
        JsonLdMetadata found = inspectJsonLdNode(item);
        if (!found.isEmpty()) {
          return found;
        }
      }
      return JsonLdMetadata.EMPTY;
    }
    if (!(node instanceof Map<?, ?> rawMap)) {
      return JsonLdMetadata.EMPTY;
    }
    Map<String, Object> map = (Map<String, Object>) rawMap;
    if (map.containsKey("@graph")) {
      JsonLdMetadata graph = inspectJsonLdNode(map.get("@graph"));
      if (!graph.isEmpty()) {
        return graph;
      }
    }
    String headline =
        firstNonBlank(stringValue(map.get("headline")), stringValue(map.get(ATTR_NAME)));
    String description = stringValue(map.get("description"));
    String author = extractPersonName(map.get("author"));
    String publisher = extractPersonName(map.get("publisher"));
    String image = extractImageUrl(map.get("image"));
    return new JsonLdMetadata(headline, description, publisher, author, image);
  }

  private static String extractPersonName(Object value) {
    if (value instanceof String str) {
      return blankToNull(str);
    }
    if (value instanceof Map<?, ?> map) {
      return stringValue(map.get(ATTR_NAME));
    }
    if (value instanceof List<?> list && !list.isEmpty()) {
      return extractPersonName(list.getFirst());
    }
    return null;
  }

  private static String extractImageUrl(Object value) {
    if (value instanceof String str) {
      return blankToNull(str);
    }
    if (value instanceof Map<?, ?> map) {
      return firstNonBlank(stringValue(map.get("url")), stringValue(map.get("contentUrl")));
    }
    if (value instanceof List<?> list && !list.isEmpty()) {
      return extractImageUrl(list.getFirst());
    }
    return null;
  }

  private static String stringValue(Object value) {
    return value instanceof String str ? blankToNull(str) : null;
  }

  private static String metaContent(Document document, String attrName, String attrValue) {
    for (Element meta : document.select("meta[" + attrName + "]")) {
      if (attrValue.equalsIgnoreCase(meta.attr(attrName))) {
        String content = meta.attr("content");
        if (!content.isBlank()) {
          return content;
        }
      }
    }
    return null;
  }

  private static String firstHeadingText(Document document) {
    Element heading = document.selectFirst("article h1, main h1, h1");
    return heading == null ? null : blankToNull(heading.text());
  }

  private static String firstRelAuthor(Document document) {
    Element author = document.selectFirst("[rel=author]");
    return author == null ? null : blankToNull(author.text());
  }

  private static String attrValue(Element element, String attr) {
    return element == null ? null : blankToNull(element.attr(attr));
  }

  private static String resolveFirstSafePublicUrl(URI base, String... candidates) {
    for (String candidate : candidates) {
      String resolved = resolveSafePublicUrl(base, candidate);
      if (resolved != null) {
        return resolved;
      }
    }
    return null;
  }

  private static String resolveSafePublicUrl(URI base, String candidate) {
    String clean = blankToNull(candidate);
    if (clean == null) {
      return null;
    }
    try {
      URI resolved = base.resolve(clean);
      return PublicWebTarget.parse(resolved.toString()).toString();
    } catch (RuntimeException _) {
      return null;
    }
  }

  private static String firstBounded(int maxCodePoints, String... candidates) {
    for (String candidate : candidates) {
      String normalized = normalizeSpaces(candidate);
      if (normalized != null) {
        return truncateCodePoints(normalized, maxCodePoints);
      }
    }
    return null;
  }

  private static String firstNonBlank(String... values) {
    for (String value : values) {
      if (value != null && !value.isBlank()) {
        return value.strip();
      }
    }
    return null;
  }

  private static String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value.strip();
  }

  private static String normalizeSpaces(String value) {
    if (value == null) {
      return null;
    }
    String normalized = value.replaceAll(WHITESPACE_REGEX, " ").strip();
    return normalized.isEmpty() ? null : normalized;
  }

  private static String truncateCodePoints(String value, int maxCodePoints) {
    if (value.codePointCount(0, value.length()) <= maxCodePoints) {
      return value;
    }
    int end = value.offsetByCodePoints(0, maxCodePoints);
    return value.substring(0, end);
  }

  private static String extractCharset(String contentType) {
    if (contentType == null) {
      return null;
    }
    Matcher matcher = CHARSET_PATTERN.matcher(contentType);
    if (!matcher.find()) {
      return null;
    }
    try {
      return Charset.forName(matcher.group(1).trim()).name();
    } catch (RuntimeException _) {
      return StandardCharsets.UTF_8.name();
    }
  }

  private record JsonLdMetadata(
      String headline,
      String description,
      String publisherName,
      String authorName,
      String imageUrl) {
    private static final JsonLdMetadata EMPTY = new JsonLdMetadata(null, null, null, null, null);

    boolean isEmpty() {
      return headline == null
          && description == null
          && publisherName == null
          && authorName == null
          && imageUrl == null;
    }
  }

  /**
   * 递归将过滤后的主文 DOM 转换为简洁规范的 CommonMark Markdown。
   */
  private static final class MarkdownRenderer {
    /**
     * 用于跳过文章顶部重复标题的规范化页面标题。
     */
    private final String normalizedPageTitle;

    /**
     * 累加渲染结果缓冲区。
     */
    private final StringBuilder out = new StringBuilder();

    /**
     * 是否已输出首个实质正文块（用于控制 H1 去重）。
     */
    private boolean firstHeadingConsumed;

    MarkdownRenderer(String pageTitle) {
      this.normalizedPageTitle = pageTitle == null ? "" : pageTitle.strip();
    }

    void renderChildren(Element parent) {
      for (Node child : parent.childNodes()) {
        renderBlockNode(child, 0);
      }
    }

    private void renderBlockNode(Node node, int listDepth) {
      if (node instanceof TextNode textNode) {
        String text = textNode.text().replaceAll(WHITESPACE_REGEX, " ").strip();
        if (!text.isEmpty()) {
          appendParagraph(text);
        }
        return;
      }
      if (!(node instanceof Element element)) {
        return;
      }
      String tag = element.normalName();
      if (HEADING_TAGS.contains(tag)) {
        renderHeading(element, tag);
        return;
      }
      switch (tag) {
        case "p" -> renderParagraph(element);
        case "blockquote" -> renderBlockquote(element);
        case "pre" -> renderCodeBlock(element);
        case TAG_UL -> renderList(element, false, listDepth);
        case TAG_OL -> renderList(element, true, listDepth);
        case "hr" -> appendBlock("---");
        case "table" -> renderTable(element);
        case TAG_IMG -> renderStandaloneImage(element);
        case "figure" -> renderFigure(element);
        default -> renderContainerChildren(element, listDepth);
      }
    }

    private void renderContainerChildren(Element element, int listDepth) {
      if (hasBlockChild(element)) {
        for (Node child : element.childNodes()) {
          renderBlockNode(child, listDepth);
        }
        return;
      }
      String inline = renderInline(element).strip();
      if (!inline.isEmpty()) {
        appendParagraph(inline);
      }
    }

    private void renderHeading(Element element, String tag) {
      String text = normalizeSpaces(renderInline(element));
      if (text == null) {
        return;
      }
      if ("h1".equals(tag) && !firstHeadingConsumed && text.equalsIgnoreCase(normalizedPageTitle)) {
        firstHeadingConsumed = true;
        return;
      }
      firstHeadingConsumed = true;
      int level = Math.min(6, Math.max(1, tag.charAt(1) - '0'));
      appendBlock("#".repeat(level) + " " + text);
    }

    private void renderParagraph(Element element) {
      String text = renderInline(element).strip();
      if (!text.isEmpty()) {
        appendParagraph(text);
      }
    }

    private void renderBlockquote(Element element) {
      String inner = renderInline(element).strip();
      if (inner.isEmpty()) {
        return;
      }
      String[] lines = inner.split("\\R");
      StringBuilder quoted = new StringBuilder();
      for (int i = 0; i < lines.length; i++) {
        if (i > 0) {
          quoted.append('\n');
        }
        quoted.append("> ").append(lines[i].strip());
      }
      appendBlock(quoted.toString());
    }

    private void renderCodeBlock(Element element) {
      Element codeChild = element.selectFirst("code");
      Element target = codeChild != null ? codeChild : element;
      String raw = target.wholeText().replace("\r\n", "\n").stripTrailing();
      if (raw.isBlank()) {
        return;
      }
      String language = extractCodeLanguage(target);
      String fence = raw.contains("```") ? "~~~~" : "```";
      appendBlock(fence + language + "\n" + raw + "\n" + fence);
    }

    private void renderList(Element listElement, boolean ordered, int depth) {
      Elements items = listElement.children();
      int index = 1;
      StringBuilder block = new StringBuilder();
      for (Element item : items) {
        if (!"li".equals(item.normalName())) {
          continue;
        }
        String indent = "  ".repeat(depth);
        String prefix = ordered ? (index++ + ". ") : "- ";
        String text = renderListItemText(item).strip();
        if (!text.isEmpty()) {
          if (!block.isEmpty()) {
            block.append('\n');
          }
          block.append(indent).append(prefix).append(text);
        }
        appendNestedLists(item, depth + 1, block);
      }
      if (!block.isEmpty()) {
        if (depth == 0) {
          appendBlock(block.toString());
        } else {
          if (!out.isEmpty()) {
            out.append('\n');
          }
          out.append(block.toString().stripTrailing());
        }
      }
    }

    private void appendNestedLists(Element item, int nextDepth, StringBuilder target) {
      for (Element child : item.children()) {
        String tag = child.normalName();
        if (TAG_UL.equals(tag) || TAG_OL.equals(tag)) {
          String nested = captureNestedList(child, TAG_OL.equals(tag), nextDepth);
          if (!nested.isEmpty()) {
            target.append('\n').append(nested);
          }
        }
      }
    }

    private String captureNestedList(Element listElement, boolean ordered, int depth) {
      MarkdownRenderer nestedRenderer = new MarkdownRenderer(null);
      nestedRenderer.renderList(listElement, ordered, depth);
      return nestedRenderer.out.toString().stripTrailing();
    }

    private String renderListItemText(Element item) {
      StringBuilder sb = new StringBuilder();
      for (Node child : item.childNodes()) {
        if (child instanceof Element el
            && (TAG_UL.equals(el.normalName()) || TAG_OL.equals(el.normalName()))) {
          continue;
        }
        sb.append(renderInlineNode(child));
      }
      return collapseInlineSpaces(sb.toString());
    }

    private void renderTable(Element table) {
      List<List<String>> rows = new ArrayList<>();
      for (Element tr : table.select("tr")) {
        List<String> cells = new ArrayList<>();
        for (Element cell : tr.select("th,td")) {
          String text = collapseInlineSpaces(renderInline(cell)).replace("|", "\\|");
          cells.add(text);
        }
        if (!cells.isEmpty()) {
          rows.add(cells);
        }
      }
      if (rows.isEmpty()) {
        return;
      }
      int cols = rows.getFirst().size();
      if (cols == 0) {
        return;
      }
      StringBuilder md = new StringBuilder();
      appendTableRow(md, rows.getFirst(), cols);
      md.append('\n');
      md.append("|").append(" --- |".repeat(cols));
      for (int i = 1; i < rows.size(); i++) {
        md.append('\n');
        appendTableRow(md, rows.get(i), cols);
      }
      appendBlock(md.toString());
    }

    private static void appendTableRow(StringBuilder md, List<String> cells, int cols) {
      md.append('|');
      for (int i = 0; i < cols; i++) {
        String value = i < cells.size() ? cells.get(i) : "";
        md.append(' ').append(value).append(" |");
      }
    }

    private void renderFigure(Element figure) {
      Element img = figure.selectFirst(TAG_IMG);
      if (img != null) {
        renderStandaloneImage(img);
      }
      Element caption = figure.selectFirst("figcaption");
      if (caption != null) {
        String text = collapseInlineSpaces(renderInline(caption));
        if (!text.isEmpty()) {
          appendParagraph("*" + text + "*");
        }
      }
    }

    private void renderStandaloneImage(Element img) {
      String md = formatImage(img);
      if (!md.isEmpty()) {
        appendBlock(md);
      }
    }

    private String renderInline(Element element) {
      StringBuilder sb = new StringBuilder();
      for (Node child : element.childNodes()) {
        sb.append(renderInlineNode(child));
      }
      return collapseInlineSpaces(sb.toString());
    }

    private String renderInlineNode(Node node) {
      if (node instanceof TextNode textNode) {
        return escapeInlineBrackets(textNode.text());
      }
      if (!(node instanceof Element element)) {
        return "";
      }
      String tag = element.normalName();
      return switch (tag) {
        case "br" -> "  \n";
        case "strong", "b" -> wrapInline(element, "**");
        case "em", "i" -> wrapInline(element, "*");
        case "del", "s" -> wrapInline(element, "~~");
        case "code" -> "`" + element.text().replace("`", "'").strip() + "`";
        case TAG_A -> formatLink(element);
        case TAG_IMG -> formatImage(element);
        default -> renderDefaultInline(element);
      };
    }

    private String wrapInline(Element element, String delimiter) {
      String inner = renderInline(element).strip();
      return inner.isEmpty() ? "" : delimiter + inner + delimiter;
    }

    private String formatLink(Element anchor) {
      String label = renderInline(anchor).strip();
      String href = resolveHttpUrl(anchor.absUrl("href"));
      if (href == null || label.isEmpty()) {
        return label;
      }
      return "[" + label + "](" + href + ")";
    }

    private String formatImage(Element img) {
      if (isTrackingPixel(img)) {
        return "";
      }
      String src = resolveHttpUrl(img.absUrl("src"));
      if (src == null) {
        return "";
      }
      String alt = escapeInlineBrackets(img.attr("alt").replaceAll("\\s+", " ").strip());
      return "![" + alt + "](" + src + ")";
    }

    private static String escapeInlineBrackets(String text) {
      return text.replace("\\", "\\\\").replace("[", "\\[").replace("]", "\\]");
    }

    private String renderDefaultInline(Element element) {
      StringBuilder sb = new StringBuilder();
      for (Node child : element.childNodes()) {
        sb.append(renderInlineNode(child));
      }
      return sb.toString();
    }

    private static boolean isTrackingPixel(Element img) {
      String width = img.attr("width").trim();
      String height = img.attr("height").trim();
      return "1".equals(width) || "1".equals(height) || "0".equals(width) || "0".equals(height);
    }

    private static String resolveHttpUrl(String raw) {
      if (raw == null || raw.isBlank()) {
        return null;
      }
      String clean = raw.strip();
      String lower = clean.toLowerCase(Locale.ROOT);
      if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
        return null;
      }
      return clean;
    }

    private static String extractCodeLanguage(Element element) {
      for (String className : element.classNames()) {
        if (className.startsWith("language-") && className.length() > 9) {
          return className.substring(9).replaceAll("[^a-zA-Z0-9_+-]", "");
        }
        if (className.startsWith("lang-") && className.length() > 5) {
          return className.substring(5).replaceAll("[^a-zA-Z0-9_+-]", "");
        }
      }
      return "";
    }

    private static boolean hasBlockChild(Element element) {
      for (Element child : element.children()) {
        String tag = child.normalName();
        if (HEADING_TAGS.contains(tag)
            || "p".equals(tag)
            || "div".equals(tag)
            || "blockquote".equals(tag)
            || "pre".equals(tag)
            || "ul".equals(tag)
            || "ol".equals(tag)
            || "table".equals(tag)
            || "figure".equals(tag)) {
          return true;
        }
      }
      return false;
    }

    private static String collapseInlineSpaces(String raw) {
      String[] lines = raw.split("\n", -1);
      StringBuilder sb = new StringBuilder();
      for (int i = 0; i < lines.length; i++) {
        if (i > 0) {
          sb.append('\n');
        }
        sb.append(lines[i].replaceAll("[ \\t\\f\\r]+", " ").strip());
      }
      return sb.toString().strip();
    }

    private void appendParagraph(String block) {
      appendBlock(block);
    }

    private void appendBlock(String block) {
      if (block == null || block.isBlank()) {
        return;
      }
      if (!out.isEmpty()) {
        out.append("\n\n");
      }
      out.append(block.strip());
    }

    String finish() {
      String normalized = out.toString().replaceAll("\\n{3,}", "\n\n").strip();
      if (normalized.length() > CaptureValidation.MAX_READABLE_MARKDOWN_CHARS) {
        return normalized
            .substring(0, CaptureValidation.MAX_READABLE_MARKDOWN_CHARS)
            .stripTrailing();
      }
      return normalized;
    }
  }
}
