package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardItem;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

/**
 * 各类材料冻结源头统一构造 {@link MaterialCard} 的后端工厂，彻底消除前端协议猜测。
 */
public final class MaterialCards {
  /** 摘要默认最大长度，与公开 OpenAPI 契约一致。 */
  public static final int MAX_SUMMARY_LENGTH = 240;

  /** 单张卡片最多携带的结构化来源条目数。 */
  public static final int MAX_ITEMS = 8;

  /** 数量统计标签前缀。 */
  private static final String COUNT_PREFIX = "共 ";

  /** 次级元信息分段分隔符。 */
  private static final String MIDDLE_DOT = " · ";

  /** 匹配 Markdown 图片语法以保留替代说明文本。 */
  private static final Pattern MARKDOWN_IMAGE = Pattern.compile("!\\[([^\\]]*)]\\([^)]*\\)");

  /** 匹配 Markdown 链接语法以保留可见链接文字。 */
  private static final Pattern MARKDOWN_LINK = Pattern.compile("\\[([^\\]]+)]\\([^)]*\\)");

  /** 匹配 Markdown 行内强调与行内代码装饰符。 */
  private static final Pattern MARKDOWN_INLINE_DECORATION = Pattern.compile("[*_~`]+");

  /** 匹配 Markdown 标题、引用与列表行前缀。 */
  private static final Pattern MARKDOWN_LINE_PREFIX =
      Pattern.compile("^\\s*(?:#{1,6}\\s+|>+\\s*|[-*+]\\s+|\\d+\\.\\s+)");

  /** MCP 结构化 JSON 响应中优先提取摘要的文本字段顺序。 */
  private static final List<String> MCP_SUMMARY_KEYS =
      List.of("summary", "description", "title", "message", "text", "content", "name");

  private MaterialCards() {}

  public static MaterialCard document(long revision, String markdown) {
    String subtitle = revision > 0 ? revisionLabel(revision) : MaterialCardKind.DOCUMENT.getDesc();
    return new MaterialCard(
        MaterialCardKind.DOCUMENT, subtitle, plainTextSummary(markdown), null, List.of());
  }

  public static MaterialCard documentBlock(String documentTitle, long revision, String source) {
    String cleanTitle = singleLine(documentTitle, 80);
    String subtitle;
    if (cleanTitle != null && revision > 0) {
      subtitle = cleanTitle + MIDDLE_DOT + revisionLabel(revision);
    } else if (revision > 0) {
      subtitle = "文章块源码" + MIDDLE_DOT + revisionLabel(revision);
    } else if (cleanTitle != null) {
      subtitle = cleanTitle;
    } else {
      subtitle = "文章块源码";
    }
    String summary = plainTextSummary(source);
    if (summary == null && source != null && !source.isBlank()) {
      summary = "源码片段（" + source.length() + " 字符）";
    }
    return new MaterialCard(MaterialCardKind.DOCUMENT, subtitle, summary, null, List.of());
  }

  public static MaterialCard capture(CaptureAgentApi.Snapshot capture, String bodyText) {
    String url = capture == null ? null : safeHttpUrl(capture.sourceUrl());
    String domain = extractDomain(url);
    String kindLabel = captureKindLabel(capture);
    long revision = capture == null ? 0 : capture.revision();
    String baseSubtitle = captureBaseSubtitle(domain, kindLabel, revision);
    String tagSuffix = formatCaptureTags(capture);
    String subtitle = tagSuffix == null ? baseSubtitle : baseSubtitle + MIDDLE_DOT + tagSuffix;
    String summary = resolveCaptureSummary(capture, bodyText);
    return new MaterialCard(MaterialCardKind.CAPTURE, subtitle, summary, url, List.of());
  }

  private static String captureKindLabel(CaptureAgentApi.Snapshot capture) {
    if (capture == null || capture.kind() == null) {
      return MaterialCardKind.CAPTURE.getDesc();
    }
    return switch (capture.kind()) {
      case "link" -> "链接卡片";
      case "quote" -> "摘录卡片";
      case "note" -> "笔记卡片";
      case "image" -> "图片卡片";
      default -> MaterialCardKind.CAPTURE.getDesc();
    };
  }

  private static String captureBaseSubtitle(String domain, String kindLabel, long revision) {
    if (domain != null && revision > 0) {
      return domain + MIDDLE_DOT + revisionLabel(revision);
    }
    if (domain != null) {
      return domain;
    }
    if (revision > 0) {
      return kindLabel + MIDDLE_DOT + revisionLabel(revision);
    }
    return kindLabel;
  }

  private static String formatCaptureTags(CaptureAgentApi.Snapshot capture) {
    if (capture == null || capture.tags() == null || capture.tags().isEmpty()) {
      return null;
    }
    List<String> formatted = new ArrayList<>();
    for (String tag : capture.tags()) {
      String clean = singleLine(tag, 30);
      if (clean == null) {
        continue;
      }
      formatted.add(clean.startsWith("#") ? clean : "#" + clean);
      if (formatted.size() >= 3) {
        break;
      }
    }
    return formatted.isEmpty() ? null : String.join(" ", formatted);
  }

  private static String resolveCaptureSummary(CaptureAgentApi.Snapshot capture, String bodyText) {
    String aiSummary = capture == null ? null : cleanPlainSummary(capture.summary());
    String imageCaption = capture == null ? null : cleanPlainSummary(capture.imageCaption());
    if (aiSummary != null && imageCaption != null) {
      return aiSummary + MIDDLE_DOT + "图片：" + imageCaption;
    }
    if (aiSummary != null) {
      return aiSummary;
    }
    String bodySummary = plainTextSummary(bodyText);
    boolean bodyIsUrlOnly = bodyText != null && safeHttpUrl(bodyText.strip()) != null;
    if (bodySummary != null && !bodyIsUrlOnly) {
      return bodySummary;
    }
    if (imageCaption != null) {
      return imageCaption;
    }
    String snapshotSummary = capture == null ? null : plainTextSummary(capture.readableMarkdown());
    if (snapshotSummary != null) {
      return snapshotSummary;
    }
    String entrySummary = capture == null ? null : captureEntrySummary(capture);
    if (entrySummary != null) {
      return entrySummary;
    }
    return bodySummary;
  }

  private static String cleanPlainSummary(String raw) {
    String normalized = singleLine(raw, MAX_SUMMARY_LENGTH);
    if (normalized == null || looksLikeRawJson(normalized)) {
      return null;
    }
    return normalized;
  }

  private static String captureEntrySummary(CaptureAgentApi.Snapshot capture) {
    if (capture.entries() != null && !capture.entries().isEmpty()) {
      for (String entry : capture.entries()) {
        String clean = plainTextSummary(entry);
        if (clean != null) {
          return clean;
        }
      }
    }
    return plainTextSummary(capture.note());
  }

  public static MaterialCard webSearch(
      String subtitle, String summary, String url, List<MaterialCardItem> items) {
    List<MaterialCardItem> normalized = normalizeItems(items);
    String primaryUrl = firstNonBlank(safeHttpUrl(url), firstItemUrl(normalized));
    String primaryDomain = firstNonBlank(extractDomain(primaryUrl), firstItemDomain(normalized));
    String resolvedSubtitle = subtitle;
    if (resolvedSubtitle == null || resolvedSubtitle.isBlank()) {
      if (!normalized.isEmpty()) {
        String countLabel = COUNT_PREFIX + normalized.size() + " 条来源";
        resolvedSubtitle =
            primaryDomain != null ? primaryDomain + MIDDLE_DOT + countLabel : countLabel;
      } else {
        resolvedSubtitle = MaterialCardKind.WEB_SEARCH.getDesc();
      }
    }
    String resolvedSummary = firstNonBlank(plainTextSummary(summary), firstItemSummary(normalized));
    return new MaterialCard(
        MaterialCardKind.WEB_SEARCH, resolvedSubtitle, resolvedSummary, primaryUrl, normalized);
  }

  public static MaterialCard webPage(
      String subtitle, String summary, String url, List<MaterialCardItem> items) {
    List<MaterialCardItem> normalized = normalizeItems(items);
    String primaryUrl = firstNonBlank(safeHttpUrl(url), firstItemUrl(normalized));
    String primaryDomain = firstNonBlank(extractDomain(primaryUrl), firstItemDomain(normalized));
    String resolvedSubtitle = subtitle;
    if (resolvedSubtitle == null || resolvedSubtitle.isBlank()) {
      if (normalized.size() > 1) {
        String countLabel = COUNT_PREFIX + normalized.size() + " 页";
        resolvedSubtitle =
            primaryDomain != null ? primaryDomain + MIDDLE_DOT + countLabel : countLabel;
      } else if (primaryDomain != null) {
        resolvedSubtitle = primaryDomain;
      } else {
        resolvedSubtitle = MaterialCardKind.WEB_PAGE.getDesc();
      }
    }
    String resolvedSummary = firstNonBlank(plainTextSummary(summary), firstItemSummary(normalized));
    return new MaterialCard(
        MaterialCardKind.WEB_PAGE, resolvedSubtitle, resolvedSummary, primaryUrl, normalized);
  }

  public static MaterialCard mcp(String connectionName, String toolName, String output) {
    String cleanConnection = singleLine(connectionName, 60);
    String cleanTool = singleLine(toolName, 60);
    String subtitle;
    if (cleanConnection != null && cleanTool != null && !cleanConnection.equals(cleanTool)) {
      subtitle = cleanConnection + MIDDLE_DOT + cleanTool;
    } else if (cleanConnection != null) {
      subtitle = cleanConnection;
    } else if (cleanTool != null) {
      subtitle = cleanTool;
    } else {
      subtitle = MaterialCardKind.MCP.getDesc();
    }
    return new MaterialCard(MaterialCardKind.MCP, subtitle, mcpSummary(output), null, List.of());
  }

  public static MaterialCard text(String subtitle, String body) {
    String summary = plainTextSummary(body);
    if (summary == null) {
      summary = structuredJsonSummary(body);
    }
    return new MaterialCard(MaterialCardKind.TEXT, subtitle, summary, null, List.of());
  }

  public static String plainTextSummary(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String trimmed = raw.strip();
    if (looksLikeRawJson(trimmed)) {
      return null;
    }
    StringBuilder out = new StringBuilder();
    boolean inFence = false;
    for (String line : trimmed.split("\\R")) {
      String stripped = line.strip();
      if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
        inFence = !inFence;
        continue;
      }
      if (inFence || stripped.isEmpty()) {
        continue;
      }
      if (stripped.matches("^[-*_]{3,}$") || stripped.matches("^\\|?\\s*:?-{2,}:?\\s*(\\|.*)?$")) {
        continue;
      }
      String cleaned = MARKDOWN_LINE_PREFIX.matcher(stripped).replaceFirst("");
      cleaned = MARKDOWN_IMAGE.matcher(cleaned).replaceAll("$1");
      cleaned = MARKDOWN_LINK.matcher(cleaned).replaceAll("$1");
      cleaned = MARKDOWN_INLINE_DECORATION.matcher(cleaned).replaceAll("");
      cleaned = cleaned.replace('|', ' ').strip();
      if (cleaned.isEmpty() || looksLikeRawJson(cleaned)) {
        continue;
      }
      if (!out.isEmpty()) {
        out.append(' ');
      }
      out.append(cleaned);
      if (out.length() >= MAX_SUMMARY_LENGTH + 40) {
        break;
      }
    }
    String result = singleLine(out.toString(), MAX_SUMMARY_LENGTH);
    if (result == null || looksLikeRawJson(result)) {
      return null;
    }
    return result;
  }

  public static String safeHttpUrl(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String trimmed = raw.strip();
    if (trimmed.length() > 2048) {
      return null;
    }
    for (int i = 0; i < trimmed.length(); i++) {
      char ch = trimmed.charAt(i);
      if (Character.isISOControl(ch) || Character.isWhitespace(ch)) {
        return null;
      }
    }
    try {
      URI uri = URI.create(trimmed);
      String scheme = uri.getScheme();
      if (scheme == null
          || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
        return null;
      }
      String host = uri.getHost();
      if (host == null || host.isBlank()) {
        return null;
      }
      return scheme.toLowerCase(Locale.ROOT) + trimmed.substring(scheme.length());
    } catch (IllegalArgumentException ignored) {
      return null;
    }
  }

  public static String extractDomain(String rawUrl) {
    String safe = safeHttpUrl(rawUrl);
    if (safe == null) {
      return null;
    }
    try {
      String host = URI.create(safe).getHost();
      if (host == null || host.isBlank()) {
        return null;
      }
      String normalized = host.toLowerCase(Locale.ROOT);
      while (normalized.endsWith(".")) {
        normalized = normalized.substring(0, normalized.length() - 1);
      }
      return normalized.isEmpty() ? null : normalized;
    } catch (IllegalArgumentException ignored) {
      return null;
    }
  }

  private static String mcpSummary(String output) {
    String plain = plainTextSummary(output);
    if (plain != null) {
      return plain;
    }
    return structuredJsonSummary(output);
  }

  private static String structuredJsonSummary(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String trimmed = raw.strip();
    if (!looksLikeRawJson(trimmed)) {
      return null;
    }
    try {
      Object decoded = JsonUtils.fromJson(trimmed, Object.class);
      if (decoded instanceof Map<?, ?> map) {
        String extracted = extractReadableFromMap(map);
        if (extracted != null) {
          return extracted;
        }
        return map.isEmpty() ? null : "返回结构化数据（" + map.size() + " 项字段）";
      }
      if (decoded instanceof List<?> list) {
        for (Object element : list) {
          if (element instanceof Map<?, ?> map) {
            String extracted = extractReadableFromMap(map);
            if (extracted != null) {
              return list.size() > 1
                  ? singleLine(COUNT_PREFIX + list.size() + " 条记录：" + extracted, MAX_SUMMARY_LENGTH)
                  : extracted;
            }
          } else if (element instanceof String text) {
            String extracted = plainTextSummary(text);
            if (extracted != null) {
              return list.size() > 1
                  ? singleLine(COUNT_PREFIX + list.size() + " 条记录：" + extracted, MAX_SUMMARY_LENGTH)
                  : extracted;
            }
          }
        }
        return list.isEmpty() ? null : "返回结构化列表（" + COUNT_PREFIX + list.size() + " 条）";
      }
    } catch (RuntimeException ignored) {
      return null;
    }
    return null;
  }

  private static String revisionLabel(long revision) {
    return "第 " + revision + " 版";
  }

  private static String extractReadableFromMap(Map<?, ?> map) {
    for (String key : MCP_SUMMARY_KEYS) {
      Object value = map.get(key);
      if (value instanceof String text) {
        String clean = plainTextSummary(text);
        if (clean != null) {
          return clean;
        }
      }
    }
    List<String> parts = new ArrayList<>();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      if (!(entry.getKey() instanceof String key) || key.isBlank()) {
        continue;
      }
      Object value = entry.getValue();
      if (value instanceof String text) {
        String clean = singleLine(text, 60);
        if (clean != null && !looksLikeRawJson(clean)) {
          parts.add(key + ": " + clean);
        }
      } else if (value instanceof Number || value instanceof Boolean) {
        parts.add(key + ": " + value);
      }
      if (parts.size() >= 3) {
        break;
      }
    }
    return parts.isEmpty() ? null : singleLine(String.join(MIDDLE_DOT, parts), MAX_SUMMARY_LENGTH);
  }

  private static List<MaterialCardItem> normalizeItems(List<MaterialCardItem> items) {
    if (items == null || items.isEmpty()) {
      return List.of();
    }
    return items.stream().filter(Objects::nonNull).limit(MAX_ITEMS).toList();
  }

  private static String firstItemUrl(List<MaterialCardItem> items) {
    return items.stream()
        .map(MaterialCardItem::url)
        .filter(Objects::nonNull)
        .findFirst()
        .orElse(null);
  }

  private static String firstItemDomain(List<MaterialCardItem> items) {
    return items.stream()
        .map(MaterialCardItem::domain)
        .filter(Objects::nonNull)
        .findFirst()
        .orElse(null);
  }

  private static String firstItemSummary(List<MaterialCardItem> items) {
    for (MaterialCardItem item : items) {
      if (item.snippet() != null && !item.snippet().isBlank()) {
        return item.snippet();
      }
    }
    for (MaterialCardItem item : items) {
      if (item.title() != null && !item.title().isBlank()) {
        return item.title();
      }
    }
    return null;
  }

  private static String firstNonBlank(String primary, String fallback) {
    return primary != null && !primary.isBlank() ? primary : fallback;
  }

  private static boolean looksLikeRawJson(String text) {
    return text.startsWith("{\"")
        || text.startsWith("[{\"")
        || (text.startsWith("{") && text.endsWith("}"))
        || (text.startsWith("[") && text.endsWith("]"));
  }

  private static String singleLine(String raw, int maxLength) {
    if (raw == null || raw.isBlank() || maxLength <= 0) {
      return null;
    }
    StringBuilder clean = new StringBuilder();
    boolean lastSpace = false;
    for (int offset = 0; offset < raw.length(); ) {
      int cp = raw.codePointAt(offset);
      offset += Character.charCount(cp);
      if (Character.isISOControl(cp) || Character.isWhitespace(cp)) {
        if (!lastSpace && !clean.isEmpty()) {
          clean.append(' ');
          lastSpace = true;
        }
        continue;
      }
      clean.appendCodePoint(cp);
      lastSpace = false;
    }
    String normalized = clean.toString().strip();
    if (normalized.isEmpty()) {
      return null;
    }
    if (normalized.length() <= maxLength) {
      return normalized;
    }
    if (maxLength == 1) {
      return "…";
    }
    int cut = maxLength - 1;
    if (cut > 0 && Character.isHighSurrogate(normalized.charAt(cut - 1))) {
      cut--;
    }
    return normalized.substring(0, cut).stripTrailing() + "…";
  }
}
