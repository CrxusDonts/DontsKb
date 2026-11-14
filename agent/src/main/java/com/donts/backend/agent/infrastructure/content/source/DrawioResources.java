package com.donts.backend.agent.infrastructure.content.source;

import static com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources.issue;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import java.util.*;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;

/**
 * 固定离线图形运行包不加载外部图片、字体、脚本或任意自定义stencil。
 */
final class DrawioResources {
  /**
   * 超链接属性名。
   */
  private static final String ATTR_HREF = "href";

  /**
   * 样式属性名。
   */
  private static final String ATTR_STYLE = "style";

  /**
   * CSS 外链函数前缀。
   */
  private static final String CSS_URL_FUNCTION = "url(";

  /**
   * 事件处理属性前缀。
   */
  private static final String EVENT_ATTR_PREFIX = "on";

  private DrawioResources() {}

  static void style(String value) {
    for (String part : value.split(";")) {
      int separator = part.indexOf('=');
      if (separator < 0) {
        continue;
      }
      String key = part.substring(0, separator).strip();
      String content = part.substring(separator + 1).strip();
      if (key.equals("image") && !content.isEmpty()) {
        throw issue(
            ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN,
            "当前离线作品不接收图片URL或嵌入图片，请使用已支持的原生图形。");
      }
      if (content.toLowerCase(Locale.ROOT).contains(CSS_URL_FUNCTION)
          || key.equals("shape") && content.startsWith("stencil(")) {
        throw issue(
            ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN, "图源不能加载字体URL或自定义stencil。");
      }
      if (key.equals("math") && content.equals("1")) {
        throw issue(ArtifactIssueCode.DIAGRAM_MATH_UNAVAILABLE, "当前固定离线运行包没有MathJax，不能静默丢失公式。");
      }
    }
  }

  static void link(String value) {
    String normalized = value.replaceAll("[\\x00-\\x20]", "").toLowerCase(Locale.ROOT);
    if (normalized.contains(":")
        && !normalized.startsWith("https:")
        && !normalized.startsWith("http:")
        && !normalized.startsWith("mailto:")
        && !normalized.startsWith("data:page/")) {
      throw issue(ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN, "图形链接不能包含可执行、本地或嵌入协议。");
    }
  }

  static void label(String value) {
    if (!value.contains("<")) {
      return;
    }
    Element body = Jsoup.parseBodyFragment(value).body();
    if (!body.select("img,script,style,iframe,object,embed,video,audio,source,link,svg,math")
        .isEmpty()) {
      throw issue(ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN, "图形HTML标签不能加载资源或执行脚本。");
    }
    for (Element element : body.getAllElements()) {
      element
          .attributes()
          .forEach(
              attribute -> {
                String key = attribute.getKey().toLowerCase(Locale.ROOT);
                String data = attribute.getValue().toLowerCase(Locale.ROOT);
                if (key.equals(ATTR_HREF)) {
                  link(attribute.getValue());
                }
                if (key.startsWith(EVENT_ATTR_PREFIX)
                    || key.equals(ATTR_STYLE) && data.contains(CSS_URL_FUNCTION)
                    || key.equals(ATTR_HREF)
                        && (data.startsWith("javascript:")
                            || data.startsWith("data:")
                            || data.startsWith("file:"))) {
                  throw issue(
                      ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN, "图形标签中包含不允许的资源或执行属性。");
                }
              });
    }
  }
}
