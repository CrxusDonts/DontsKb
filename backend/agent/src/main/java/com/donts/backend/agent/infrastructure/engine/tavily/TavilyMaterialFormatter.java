package com.donts.backend.agent.infrastructure.engine.tavily;

import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardItem;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;

/** 将 Tavily 结构化响应转换为供用户卡片、阅读器与模型引用的可读标题、正文与来源链接。 */
final class TavilyMaterialFormatter {
  /** 搜索类外部材料的 UTF-8 字节上限（与 ResearchPolicy 一致）。 */
  private static final int MAX_EXTERNAL_BYTES = 65_536;

  /** 网页提取类材料的 UTF-8 字节上限（与 ResearchPolicy 一致）。 */
  private static final int MAX_WEB_BYTES = 1_048_576;

  /** 标题补充段最大码点数。 */
  private static final int MAX_SUFFIX_CODE_POINTS = 60;

  /** Tavily 响应中的来源列表字段名。 */
  private static final String FIELD_SOURCES = "sources";

  /** Tavily 请求与响应中的链接字段名。 */
  private static final String FIELD_URL = "url";

  private TavilyMaterialFormatter() {}

  static String title(TavilyOperation operation, TavilyRequest request, String rawText) {
    Map<?, ?> parsed = parseEvidence(rawText);
    String suffix =
        switch (operation) {
          case SEARCH -> queryTitle(request, parsed);
          case EXTRACT -> sourceTitle(parsed, request);
        };
    String cleaned = normalizeSuffix(suffix);
    if (cleaned.isEmpty()) {
      return defaultTitle(operation);
    }
    return switch (operation) {
      case SEARCH -> "网络搜索 · " + cleaned;
      case EXTRACT -> "网页正文 · " + cleaned;
    };
  }

  static String body(TavilyOperation operation, String rawText) {
    if (StringUtils.isBlank(rawText)) {
      return StringUtils.defaultString(rawText);
    }
    Map<?, ?> parsed = parseEvidence(rawText);
    if (parsed == null) {
      return rawText;
    }
    String formatted = formatEvidence(parsed);
    if (formatted.isBlank()) {
      return rawText;
    }
    int maxBytes = operation == TavilyOperation.EXTRACT ? MAX_WEB_BYTES : MAX_EXTERNAL_BYTES;
    return BoundedToolOutput.readText(formatted, 0, maxBytes).text();
  }

  static List<String> sourceUrls(String rawText) {
    Map<?, ?> parsed = parseEvidence(rawText);
    if (parsed == null) {
      return List.of();
    }
    List<String> urls = new ArrayList<>();
    for (SourceItem source : extractSources(parsed.get(FIELD_SOURCES))) {
      String safe = MaterialCards.safeHttpUrl(source.url());
      if (safe != null && !urls.contains(safe)) {
        urls.add(safe);
      }
    }
    return List.copyOf(urls);
  }

  static MaterialCard card(TavilyOperation operation, TavilyRequest request, String rawText) {
    Map<?, ?> parsed = parseEvidence(rawText);
    List<SourceItem> sources =
        parsed == null ? List.of() : extractSources(parsed.get(FIELD_SOURCES));
    List<String> limitations =
        parsed == null ? List.of() : extractLimitations(parsed.get("limitations"));
    List<MaterialCardItem> items = new ArrayList<>();
    for (int i = 0; i < sources.size() && items.size() < MaterialCards.MAX_ITEMS; i++) {
      SourceItem source = sources.get(i);
      String itemTitle = !source.title().isEmpty() ? source.title() : null;
      String itemUrl = MaterialCards.safeHttpUrl(source.url());
      String itemSnippet = MaterialCards.plainTextSummary(source.content());
      if (itemTitle == null && itemUrl == null && itemSnippet == null) {
        continue;
      }
      items.add(new MaterialCardItem(itemTitle, itemUrl, null, itemSnippet));
    }
    String primaryUrl = firstSafeUrl(items, request);
    String primaryDomain = MaterialCards.extractDomain(primaryUrl);
    if (primaryDomain == null) {
      primaryDomain =
          items.stream()
              .map(MaterialCardItem::domain)
              .filter(StringUtils::isNotBlank)
              .findFirst()
              .orElse(null);
    }
    String fallbackSummary =
        !limitations.isEmpty()
            ? String.join("；", limitations)
            : parsed == null ? MaterialCards.plainTextSummary(rawText) : null;
    if (operation == TavilyOperation.EXTRACT) {
      String subtitle = webPageSubtitle(primaryDomain, sources.size());
      String summary = StringUtils.defaultIfBlank(firstItemSnippet(items), fallbackSummary);
      return MaterialCards.webPage(subtitle, summary, primaryUrl, items);
    }
    String subtitle = webSearchSubtitle(primaryDomain, sources.size());
    String summary = StringUtils.defaultIfBlank(firstItemSnippet(items), fallbackSummary);
    return MaterialCards.webSearch(subtitle, summary, primaryUrl, items);
  }

  static String defaultTitle(TavilyOperation operation) {
    return switch (operation) {
      case SEARCH -> "网络搜索";
      case EXTRACT -> "网页正文";
    };
  }

  private static Map<?, ?> parseEvidence(String rawText) {
    if (rawText == null) {
      return null;
    }
    String trimmed = rawText.strip();
    if (!trimmed.startsWith("{")) {
      return null;
    }
    try {
      Object decoded = JsonUtils.fromJson(trimmed, Object.class);
      if (!(decoded instanceof Map<?, ?> map)) {
        return null;
      }
      return map.get(FIELD_SOURCES) instanceof List<?> ? map : null;
    } catch (RuntimeException ignored) {
      return null;
    }
  }

  private static String formatEvidence(Map<?, ?> evidence) {
    List<SourceItem> sources = extractSources(evidence.get(FIELD_SOURCES));
    List<String> limitations = extractLimitations(evidence.get("limitations"));
    StringBuilder out = new StringBuilder();
    if (!sources.isEmpty()) {
      if (sources.size() == 1) {
        appendSingleSource(out, sources.getFirst());
      } else {
        for (int i = 0; i < sources.size(); i++) {
          if (i > 0) {
            out.append("\n\n");
          }
          appendNumberedSource(out, i + 1, sources.get(i));
        }
      }
    } else if (!limitations.isEmpty()) {
      return String.join("\n", limitations).strip();
    } else {
      out.append("未返回可核实的公开来源。");
    }
    if (!limitations.isEmpty()) {
      out.append("\n\n说明：").append(String.join("；", limitations));
    }
    return out.toString().strip();
  }

  private static void appendSingleSource(StringBuilder out, SourceItem item) {
    boolean hasTitle = !item.title().isEmpty() && !item.title().equals(item.url());
    if (hasTitle) {
      out.append(item.title());
    }
    if (!item.url().isEmpty()) {
      if (!out.isEmpty()) {
        out.append('\n');
      }
      out.append("来源：").append(item.url());
    }
    if (!item.content().isEmpty()) {
      if (!out.isEmpty()) {
        out.append("\n\n");
      }
      out.append(item.content());
    }
  }

  private static void appendNumberedSource(StringBuilder out, int index, SourceItem item) {
    String heading = !item.title().isEmpty() ? item.title() : item.url();
    out.append(index).append(". ").append(heading);
    if (!item.url().isEmpty() && !item.url().equals(heading)) {
      out.append('\n').append("来源：").append(item.url());
    }
    if (!item.content().isEmpty()) {
      out.append('\n').append(item.content());
    }
  }

  private static String queryTitle(TavilyRequest request, Map<?, ?> parsed) {
    if (request != null && request.parameters().get("query") instanceof String q && !q.isBlank()) {
      return q;
    }
    return sourceTitle(parsed, request);
  }

  private static String sourceTitle(Map<?, ?> parsed, TavilyRequest request) {
    if (parsed != null) {
      for (SourceItem item : extractSources(parsed.get(FIELD_SOURCES))) {
        if (!item.title().isEmpty() && !item.title().equals(item.url())) {
          return item.title();
        }
        String host = hostLabel(item.url());
        if (!host.isEmpty()) {
          return host;
        }
      }
    }
    if (request != null
        && request.parameters().get("urls") instanceof List<?> list
        && !list.isEmpty()
        && list.getFirst() instanceof String url) {
      return hostLabel(url);
    }
    return "";
  }

  private static List<SourceItem> extractSources(Object rawSources) {
    if (!(rawSources instanceof List<?> list)) {
      return List.of();
    }
    List<SourceItem> items = new ArrayList<>();
    for (Object value : list) {
      if (!(value instanceof Map<?, ?> map)) {
        continue;
      }
      String url = text(map.get(FIELD_URL));
      String title = text(map.get("title"));
      String content = text(map.get("content"));
      if (url.isEmpty() && title.isEmpty() && content.isEmpty()) {
        continue;
      }
      items.add(new SourceItem(title, url, content));
    }
    return items;
  }

  private static List<String> extractLimitations(Object rawLimitations) {
    if (!(rawLimitations instanceof List<?> list)) {
      return List.of();
    }
    List<String> items = new ArrayList<>();
    for (Object value : list) {
      String line = text(value);
      if (!line.isEmpty()) {
        items.add(line);
      }
    }
    return items;
  }

  private static String hostLabel(String rawUrl) {
    if (StringUtils.isBlank(rawUrl)) {
      return "";
    }
    try {
      URI uri = URI.create(rawUrl.strip());
      String host = uri.getHost();
      if (StringUtils.isBlank(host)) {
        return rawUrl.strip();
      }
      String path = uri.getPath();
      if (StringUtils.isNotBlank(path) && !"/".equals(path)) {
        return host + path;
      }
      return host;
    } catch (IllegalArgumentException ignored) {
      return rawUrl.strip();
    }
  }

  private static String normalizeSuffix(String value) {
    if (StringUtils.isBlank(value)) {
      return "";
    }
    String normalized = StringUtils.normalizeSpace(value);
    StringBuilder clean = new StringBuilder();
    int codePoints = 0;
    for (int offset = 0; offset < normalized.length() && codePoints < MAX_SUFFIX_CODE_POINTS; ) {
      int cp = normalized.codePointAt(offset);
      offset += Character.charCount(cp);
      if (!Character.isISOControl(cp)) {
        clean.appendCodePoint(cp);
        codePoints++;
      }
    }
    return clean.toString().strip();
  }

  private static String webSearchSubtitle(String primaryDomain, int sourceCount) {
    if (sourceCount > 0) {
      return primaryDomain != null
          ? primaryDomain + " · 共 " + sourceCount + " 条来源"
          : "共 " + sourceCount + " 条来源";
    }
    return "网络搜索";
  }

  private static String webPageSubtitle(String primaryDomain, int sourceCount) {
    if (sourceCount > 1) {
      return primaryDomain != null
          ? primaryDomain + " · 共 " + sourceCount + " 个网页"
          : "共 " + sourceCount + " 个网页";
    }
    return primaryDomain != null ? primaryDomain : "网页正文";
  }

  private static String firstSafeUrl(List<MaterialCardItem> items, TavilyRequest request) {
    for (MaterialCardItem item : items) {
      if (item.url() != null) {
        return item.url();
      }
    }
    if (request != null && request.parameters().get("urls") instanceof List<?> list) {
      for (Object value : list) {
        if (value instanceof String url) {
          String safe = MaterialCards.safeHttpUrl(url);
          if (safe != null) {
            return safe;
          }
        }
      }
    }
    return null;
  }

  private static String firstItemSnippet(List<MaterialCardItem> items) {
    for (MaterialCardItem item : items) {
      if (StringUtils.isNotBlank(item.snippet())) {
        return item.snippet();
      }
    }
    return null;
  }

  private static String text(Object value) {
    return value instanceof String s ? s.strip() : "";
  }

  /**
   * 解析自 Tavily JSON 的单条来源条目。
   *
   * @param title 来源标题
   * @param url 公开来源链接
   * @param content 来源正文或摘要
   */
  private record SourceItem(String title, String url, String content) {}
}
