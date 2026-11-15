package com.donts.backend.capture.infrastructure.preview;

import com.donts.backend.capture.application.preview.port.WebMetadataParser;
import com.donts.backend.capture.domain.preview.model.PreviewError;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PublicWebTarget;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.common.json.JsonUtils;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.Charset;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;
import org.springframework.stereotype.Component;

/**
 * 只解析已持有HTML字节和JSON-LD，不执行脚本、XML实体或加载子资源。
 */
@Component
public class JsoupMetadataParser implements WebMetadataParser {
  /**
   * HTML元信息名称属性。
   */
  private static final String META_NAME = "name";

  /**
   * HTML元信息属性名。
   */
  private static final String META_PROPERTY = "property";

  /**
   * HTML元信息内容属性。
   */
  private static final String META_CONTENT = "content";

  /**
   * 页面描述的标准元信息名称。
   */
  private static final String DESCRIPTION = "description";

  /**
   * JSON-LD中的名称字段。
   */
  private static final String STRUCTURED_NAME = "name";

  /**
   * HTTP charset参数，不把网页声明当作网络地址。
   */
  private static final Pattern CHARSET =
      Pattern.compile("(?i)(?:^|;)\\s*charset\\s*=\\s*[\"']?([^;\\s\"']+)");

  private static String canonicalUrl(Document html, Map<?, ?> json, URI source) {
    Element link = html.selectFirst("link[rel~=canonical][href]");
    for (String candidate :
        new String[] {
          meta(html, META_PROPERTY, "og:url"),
          meta(html, META_NAME, "twitter:url"),
          scalar(json.get("url")),
          link == null ? null : link.attr("href")
        }) {
      if (candidate != null && !candidate.isBlank()) {
        try {
          return PublicWebTarget.parse(source.resolve(candidate.strip()).toString()).toString();
        } catch (RuntimeException _) {
          /* 不把不安全声明作为可信规范地址返回。 */
        }
      }
    }
    return null;
  }

  private static String meta(Document html, String attribute, String value) {
    for (Element element : html.getElementsByTag("meta")) {
      if (element.attr(attribute).equalsIgnoreCase(value)
          && element.hasAttr(META_CONTENT)
          && !element.attr(META_CONTENT).isBlank()) {
        return element.attr(META_CONTENT);
      }
    }
    return null;
  }

  private static Map<?, ?> structuredData(Document html) {
    List<Element> declarations = html.select("script[type=application/ld+json]");
    for (Element script : declarations.subList(0, Math.min(20, declarations.size()))) {
      String raw = script.data();
      if (raw.length() <= 262144) {
        Map<?, ?> structured = parseStructuredDeclaration(raw);
        if (!structured.isEmpty()) {
          return structured;
        }
      }
    }
    return Map.of();
  }

  private static Map<?, ?> parseStructuredDeclaration(String raw) {
    try {
      Object parsed = JsonUtils.fromJson(raw, Object.class);
      ArrayDeque<Object> queue = new ArrayDeque<>();
      if (parsed != null) {
        queue.add(parsed);
      }
      int nodes = 0;
      while (!queue.isEmpty() && ++nodes <= 1000) {
        Object item = queue.removeFirst();
        if (item instanceof Map<?, ?> object) {
          if (object.containsKey("headline")
              || object.containsKey(DESCRIPTION)
              || object.containsKey(STRUCTURED_NAME)) {
            return object;
          }
          Object graph = object.get("@graph");
          if (graph != null) {
            queue.add(graph);
          }
        } else if (item instanceof List<?> array) {
          array.stream().filter(Objects::nonNull).forEach(queue::addLast);
        }
      }
    } catch (RuntimeException _) {
      /* 格式损坏的声明不影响普通HTML的真实回退。 */
    }
    return Map.of();
  }

  private static String scalar(Object value) {
    return value instanceof String text ? text : null;
  }

  private static String first(String... values) {
    for (String value : values) {
      if (value != null && !value.isBlank()) {
        return value;
      }
    }
    return null;
  }

  private static String text(String value, int maximum) {
    if (value == null) {
      return null;
    }
    StringBuilder cleaned = new StringBuilder();
    value
        .codePoints()
        .forEach(
            point -> {
              if (point >= 0xd800 && point <= 0xdfff || Character.isISOControl(point)) {
                cleaned.append(' ');
              } else {
                cleaned.appendCodePoint(point);
              }
            });
    String result = cleaned.toString().strip();
    if (result.isEmpty()) {
      return null;
    }
    return result.codePointCount(0, result.length()) <= maximum
        ? result
        : result.substring(0, result.offsetByCodePoints(0, maximum));
  }

  public WebMetadata parse(byte[] bytes, String contentType, URI source) {
    if (bytes == null || bytes.length > SafeWebFetcher.MAX_BYTES) {
      throw new PreviewFailure(PreviewError.TOO_LARGE);
    }
    try {
      Matcher matcher = CHARSET.matcher(contentType);
      String charset = matcher.find() ? matcher.group(1) : null;
      if (charset != null && !Charset.isSupported(charset)) {
        throw new PreviewFailure(PreviewError.PARSE_ERROR);
      }
      Document html =
          Jsoup.parse(
              new ByteArrayInputStream(bytes),
              charset,
              source.toString(),
              Parser.htmlParser().setMaxDepth(100));
      Map<?, ?> json = structuredData(html);
      String title =
          first(
              meta(html, META_PROPERTY, "og:title"),
              meta(html, META_NAME, "twitter:title"),
              scalar(json.get("headline")),
              scalar(json.get(STRUCTURED_NAME)),
              html.title());
      String description =
          first(
              meta(html, META_PROPERTY, "og:description"),
              meta(html, META_NAME, "twitter:description"),
              scalar(json.get(DESCRIPTION)),
              meta(html, META_NAME, DESCRIPTION));
      String publisher = scalar(json.get("publisher"));
      if (json.get("publisher") instanceof Map<?, ?> object) {
        publisher = scalar(object.get(STRUCTURED_NAME));
      }
      String site =
          first(
              meta(html, META_PROPERTY, "og:site_name"),
              publisher,
              meta(html, META_NAME, "application-name"));
      String canonical = canonicalUrl(html, json, source);
      // 标题/描述是纯文字JSON字段；调用方以文本节点显示，永远不输出可执行HTML片段。
      return new WebMetadata(text(title, 300), text(description, 2000), text(site, 200), canonical);
    } catch (PreviewFailure failure) {
      throw failure;
    } catch (IOException | RuntimeException _) {
      throw new PreviewFailure(PreviewError.PARSE_ERROR);
    }
  }
}
