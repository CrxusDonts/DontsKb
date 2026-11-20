package com.donts.backend.agent.application.material.dto;

import java.net.URI;
import java.util.Locale;

/**
 * 卡片契约边界的基础清洗与安全校验，确保反序列化与直接构造均满足公开约束。
 */
final class MaterialCardSanitizer {
  /** 次级说明最大 UTF-16 长度。 */
  static final int MAX_SUBTITLE_LENGTH = 120;

  /** 单条来源标题最大 UTF-16 长度。 */
  static final int MAX_ITEM_TITLE_LENGTH = 160;

  /** 规范化域名最大 UTF-16 长度。 */
  static final int MAX_DOMAIN_LENGTH = 120;

  /** 纯文本摘要与条目摘录最大 UTF-16 长度。 */
  static final int MAX_SUMMARY_LENGTH = 240;

  /** 安全公开链接最大 UTF-16 长度。 */
  static final int MAX_URL_LENGTH = 2048;

  /** 单张卡片最多保留的来源条目数。 */
  static final int MAX_ITEMS = 8;

  private MaterialCardSanitizer() {}

  static String singleLine(String raw, int maxLength) {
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
    return truncate(normalized, maxLength);
  }

  static String summary(String raw, int maxLength) {
    String normalized = singleLine(raw, maxLength);
    if (normalized == null || looksLikeRawJson(normalized)) {
      return null;
    }
    return normalized;
  }

  static String safeHttpUrl(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String trimmed = raw.strip();
    if (trimmed.length() > MAX_URL_LENGTH) {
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
      String lowerScheme = scheme.toLowerCase(Locale.ROOT);
      return lowerScheme + trimmed.substring(scheme.length());
    } catch (IllegalArgumentException ignored) {
      return null;
    }
  }

  static String extractDomain(String safeUrl) {
    if (safeUrl == null || safeUrl.isBlank()) {
      return null;
    }
    try {
      URI uri = URI.create(safeUrl);
      String host = uri.getHost();
      if (host == null || host.isBlank()) {
        return null;
      }
      String normalized = host.toLowerCase(Locale.ROOT);
      while (normalized.endsWith(".")) {
        normalized = normalized.substring(0, normalized.length() - 1);
      }
      return normalized.isEmpty() ? null : truncate(normalized, MAX_DOMAIN_LENGTH);
    } catch (IllegalArgumentException ignored) {
      return null;
    }
  }

  private static boolean looksLikeRawJson(String text) {
    return text.startsWith("{\"")
        || text.startsWith("[{\"")
        || (text.startsWith("{") && text.endsWith("}"))
        || (text.startsWith("[") && text.endsWith("]"));
  }

  private static String truncate(String value, int maxLength) {
    if (value.length() <= maxLength) {
      return value;
    }
    if (maxLength == 1) {
      return "…";
    }
    int cut = maxLength - 1;
    if (cut > 0 && Character.isHighSurrogate(value.charAt(cut - 1))) {
      cut--;
    }
    return value.substring(0, cut).stripTrailing() + "…";
  }
}
