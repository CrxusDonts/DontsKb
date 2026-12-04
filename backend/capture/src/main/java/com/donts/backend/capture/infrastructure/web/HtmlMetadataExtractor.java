package com.donts.backend.capture.infrastructure.web;

import com.donts.backend.capture.domain.snapshot.model.PublicWebTarget;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.util.List;
import java.util.Map;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

/**
 * 网页快照元数据抽取器：按 OG / Twitter Card / JSON-LD / DOM 兜底顺序提取并有界裁剪字段。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class HtmlMetadataExtractor {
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
   * 常用 Meta 属性名常量。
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

  static WebMetadata extract(Document document, URI source) {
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
    return new WebMetadata(title, description, siteName, author, canonicalUrl, coverImageUrl);
  }

  static String normalizeSpaces(String value) {
    if (value == null) {
      return null;
    }
    String normalized = value.replaceAll(WHITESPACE_REGEX, " ").strip();
    return normalized.isEmpty() ? null : normalized;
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

  private static String truncateCodePoints(String value, int maxCodePoints) {
    if (value.codePointCount(0, value.length()) <= maxCodePoints) {
      return value;
    }
    int end = value.offsetByCodePoints(0, maxCodePoints);
    return value.substring(0, end);
  }

  /**
   * 抽取后的结构化网页元数据。
   *
   * @param title 页面标题
   * @param description 页面摘要
   * @param siteName 站点名称
   * @param author 作者名称
   * @param canonicalUrl 规范化公开 URL
   * @param coverImageUrl 公开封面图 URL
   */
  record WebMetadata(
      String title,
      String description,
      String siteName,
      String author,
      String canonicalUrl,
      String coverImageUrl) {}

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
}
