package com.donts.backend.agent.infrastructure.engine.tavily;

import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardItem;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 将 Tavily 结构化响应转换为供用户卡片与阅读器直接展示的可读标题与正文，避免在前端裸露原始 JSON。
 */
final class TavilyMaterialFormatter {
  /** 搜索与研究类外部材料的 UTF-8 字节上限（与 ResearchPolicy 一致）。 */
  private static final int MAX_EXTERNAL_BYTES = 65536;

  /** 网页提取与爬取类材料的 UTF-8 字节上限（与 ResearchPolicy 一致）。 */
  private static final int MAX_WEB_BYTES = 1048576;

  /** 标题补充段最大码点数。 */
  private static final int MAX_SUFFIX_CODE_POINTS = 60;

  /** Tavily 响应中的来源列表字段名。 */
  private static final String FIELD_SOURCES = "sources";

  /** Tavily 响应中的研究报告字段名。 */
  private static final String FIELD_REPORT = "report";

  /** Tavily 请求与响应中的链接字段名。 */
  private static final String FIELD_URL = "url";

  private TavilyMaterialFormatter() {}

  static String title(TavilyOperation operation, TavilyRequest request, String rawText) {
    Map<?, ?> parsed = parseEvidence(rawText);
    String suffix =
        switch (operation) {
          case SEARCH -> queryTitle(request, parsed);
          case EXTRACT -> sourceTitle(parsed, request);
          case CRAWL -> sourceTitle(parsed, request);
          case RESEARCH, RESULT -> researchTitle(parsed);
        };
    String cleaned = normalizeSuffix(suffix);
    if (cleaned.isEmpty()) {
      return defaultTitle(operation);
    }
    return switch (operation) {
      case SEARCH -> "Tavily 搜索 · " + cleaned;
      case EXTRACT -> "Tavily 网页 · " + cleaned;
      case CRAWL -> "Tavily 站点 · " + cleaned;
      case RESEARCH, RESULT -> "Tavily 研究 · " + cleaned;
    };
  }

  static String body(TavilyOperation operation, String rawText) {
    if (rawText == null || rawText.isBlank()) {
      return rawText == null ? "" : rawText;
    }
    Map<?, ?> parsed = parseEvidence(rawText);
    if (parsed == null) {
      return rawText;
    }
    String formatted = formatEvidence(parsed);
    if (formatted.isBlank()) {
      return rawText;
    }
    int maxBytes =
        operation == TavilyOperation.EXTRACT || operation == TavilyOperation.CRAWL
            ? MAX_WEB_BYTES
            : MAX_EXTERNAL_BYTES;
    return truncateUtf8(formatted, maxBytes);
  }

  static MaterialCard card(TavilyOperation operation, TavilyRequest request, String rawText) {
    Map<?, ?> parsed = parseEvidence(rawText);
    List<SourceItem> sources =
        parsed == null ? List.of() : extractSources(parsed.get(FIELD_SOURCES));
    List<String> limitations =
        parsed == null ? List.of() : extractLimitations(parsed.get("limitations"));
    String report = parsed == null ? "" : text(parsed.get(FIELD_REPORT));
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
              .filter(domain -> domain != null && !domain.isBlank())
              .findFirst()
              .orElse(null);
    }
    String fallbackSummary =
        !limitations.isEmpty()
            ? String.join("；", limitations)
            : parsed == null ? MaterialCards.plainTextSummary(rawText) : null;
    if (operation == TavilyOperation.EXTRACT || operation == TavilyOperation.CRAWL) {
      String subtitle = webPageSubtitle(operation, primaryDomain, sources.size());
      String summary = firstItemSnippet(items);
      if (summary == null) {
        summary = fallbackSummary;
      }
      return MaterialCards.webPage(subtitle, summary, primaryUrl, items);
    }
    String subtitle = webSearchSubtitle(operation, primaryDomain, sources.size());
    String summary = !report.isEmpty() ? MaterialCards.plainTextSummary(report) : null;
    if (summary == null) {
      summary = firstItemSnippet(items);
    }
    if (summary == null) {
      summary = fallbackSummary;
    }
    return MaterialCards.webSearch(subtitle, summary, primaryUrl, items);
  }

  static String defaultTitle(TavilyOperation operation) {
    return switch (operation) {
      case SEARCH -> "Tavily 网络搜索";
      case EXTRACT -> "Tavily 网页正文";
      case CRAWL -> "Tavily 同站资料";
      case RESEARCH, RESULT -> "Tavily 研究报告";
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
      boolean hasSources = map.get(FIELD_SOURCES) instanceof List<?>;
      boolean hasReport = map.get(FIELD_REPORT) instanceof String;
      return hasSources || hasReport ? map : null;
    } catch (RuntimeException ignored) {
      return null;
    }
  }

  private static String formatEvidence(Map<?, ?> evidence) {
    String report = text(evidence.get(FIELD_REPORT));
    List<SourceItem> sources = extractSources(evidence.get(FIELD_SOURCES));
    List<String> limitations = extractLimitations(evidence.get("limitations"));
    StringBuilder out = new StringBuilder();
    if (!report.isEmpty()) {
      out.append(report);
      if (!sources.isEmpty()) {
        out.append("\n\n## 参考来源\n");
        for (int i = 0; i < sources.size(); i++) {
          SourceItem item = sources.get(i);
          out.append(i + 1).append(". ");
          if (!item.title().isEmpty() && !item.title().equals(item.url())) {
            out.append(item.title());
            if (!item.url().isEmpty()) {
              out.append(" — ").append(item.url());
            }
          } else {
            out.append(item.url());
          }
          out.append('\n');
        }
      }
    } else if (!sources.isEmpty()) {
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
      out.append(String.join("\n", limitations));
      return out.toString().strip();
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
      if (out.length() > 0) {
        out.append('\n');
      }
      out.append("来源：").append(item.url());
    }
    if (!item.content().isEmpty()) {
      if (out.length() > 0) {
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
      List<SourceItem> sources = extractSources(parsed.get(FIELD_SOURCES));
      for (SourceItem item : sources) {
        if (!item.title().isEmpty() && !item.title().equals(item.url())) {
          return item.title();
        }
        String host = hostLabel(item.url());
        if (!host.isEmpty()) {
          return host;
        }
      }
    }
    if (request != null) {
      Object singleUrl = request.parameters().get(FIELD_URL);
      if (singleUrl instanceof String url) {
        return hostLabel(url);
      }
      Object urls = request.parameters().get("urls");
      if (urls instanceof List<?> list
          && !list.isEmpty()
          && list.getFirst() instanceof String url) {
        return hostLabel(url);
      }
    }
    return "";
  }

  private static String researchTitle(Map<?, ?> parsed) {
    if (parsed == null) {
      return "";
    }
    String report = text(parsed.get(FIELD_REPORT));
    if (!report.isEmpty()) {
      for (String line : report.split("\\R")) {
        String stripped = line.strip();
        if (stripped.isEmpty()) {
          continue;
        }
        String heading = stripped.replaceFirst("^#+\\s*", "").strip();
        if (!heading.isEmpty()) {
          return heading;
        }
      }
    }
    return sourceTitle(parsed, null);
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
    if (rawUrl == null || rawUrl.isBlank()) {
      return "";
    }
    try {
      URI uri = URI.create(rawUrl.strip());
      String host = uri.getHost();
      if (host == null || host.isBlank()) {
        return rawUrl.strip();
      }
      String path = uri.getPath();
      if (path != null && !path.isBlank() && !"/".equals(path)) {
        return host + path;
      }
      return host;
    } catch (IllegalArgumentException ignored) {
      return rawUrl.strip();
    }
  }

  private static String normalizeSuffix(String value) {
    if (value == null || value.isBlank()) {
      return "";
    }
    StringBuilder clean = new StringBuilder();
    boolean lastSpace = false;
    int codePoints = 0;
    for (int offset = 0; offset < value.length(); ) {
      int cp = value.codePointAt(offset);
      offset += Character.charCount(cp);
      if (Character.isISOControl(cp) || Character.isWhitespace(cp)) {
        if (!lastSpace && clean.length() > 0) {
          if (codePoints >= MAX_SUFFIX_CODE_POINTS) {
            break;
          }
          clean.append(' ');
          codePoints++;
          lastSpace = true;
        }
        continue;
      }
      if (codePoints >= MAX_SUFFIX_CODE_POINTS) {
        break;
      }
      clean.appendCodePoint(cp);
      codePoints++;
      lastSpace = false;
    }
    return clean.toString().strip();
  }

  private static String truncateUtf8(String value, int maxBytes) {
    if (value.getBytes(StandardCharsets.UTF_8).length <= maxBytes) {
      return value;
    }
    StringBuilder out = new StringBuilder();
    int bytes = 0;
    for (int offset = 0; offset < value.length(); ) {
      int cp = value.codePointAt(offset);
      String next = new String(Character.toChars(cp));
      int count = next.getBytes(StandardCharsets.UTF_8).length;
      if (bytes + count > maxBytes) {
        break;
      }
      out.append(next);
      bytes += count;
      offset += Character.charCount(cp);
    }
    return out.toString();
  }

  private static String webSearchSubtitle(
      TavilyOperation operation, String primaryDomain, int sourceCount) {
    if (sourceCount > 0) {
      if (primaryDomain != null) {
        return primaryDomain + " · 共 " + sourceCount + " 条来源";
      }
      return (operation == TavilyOperation.RESEARCH || operation == TavilyOperation.RESULT
              ? "研究报告 · "
              : "")
          + "共 "
          + sourceCount
          + " 条来源";
    }
    return operation == TavilyOperation.RESEARCH || operation == TavilyOperation.RESULT
        ? "研究报告"
        : "网络搜索";
  }

  private static String webPageSubtitle(
      TavilyOperation operation, String primaryDomain, int sourceCount) {
    if (sourceCount > 1) {
      String unit = operation == TavilyOperation.CRAWL ? "页" : "个网页";
      return primaryDomain != null
          ? primaryDomain + " · 共 " + sourceCount + " " + unit
          : "共 " + sourceCount + " " + unit;
    }
    if (primaryDomain != null) {
      return primaryDomain;
    }
    return operation == TavilyOperation.CRAWL ? "同站资料" : "网页正文";
  }

  private static String firstSafeUrl(List<MaterialCardItem> items, TavilyRequest request) {
    for (MaterialCardItem item : items) {
      if (item.url() != null) {
        return item.url();
      }
    }
    if (request != null) {
      Object singleUrl = request.parameters().get(FIELD_URL);
      if (singleUrl instanceof String url) {
        String safe = MaterialCards.safeHttpUrl(url);
        if (safe != null) {
          return safe;
        }
      }
      Object urls = request.parameters().get("urls");
      if (urls instanceof List<?> list) {
        for (Object value : list) {
          if (value instanceof String url) {
            String safe = MaterialCards.safeHttpUrl(url);
            if (safe != null) {
              return safe;
            }
          }
        }
      }
    }
    return null;
  }

  private static String firstItemSnippet(List<MaterialCardItem> items) {
    for (MaterialCardItem item : items) {
      if (item.snippet() != null && !item.snippet().isBlank()) {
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
