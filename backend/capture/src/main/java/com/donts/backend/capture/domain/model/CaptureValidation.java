package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 收集领域的纯文本、标识、URL 与标签规范化校验工具。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class CaptureValidation {
  /**
   * 单张卡片正文原始文本最大码点数。
   */
  public static final int MAX_RAW_TEXT_CODE_POINTS = 20_000;

  /**
   * 用户标题最大码点数。
   */
  public static final int MAX_TITLE_CODE_POINTS = 300;

  /**
   * 单条轻追记最大码点数。
   */
  public static final int MAX_ENTRY_CODE_POINTS = 10_000;

  /**
   * 网页主文 Markdown 最大字符数。
   */
  public static final int MAX_READABLE_MARKDOWN_CHARS = 120_000;

  /**
   * 单个标签最大码点数。
   */
  public static final int MAX_TAG_CODE_POINTS = 50;

  /**
   * 单次创建或编辑允许的最大标签数。
   */
  public static final int MAX_TAGS_PER_REQUEST = 20;

  /**
   * 单张卡片最多关联的附件数量。
   */
  public static final int MAX_ASSETS_PER_CAPTURE = 20;

  /**
   * 来源 URL 最大字符长度。
   */
  public static final int MAX_URL_LENGTH = 4096;

  /**
   * 允许的公开网页协议集合。
   */
  private static final List<String> ALLOWED_SCHEMES = List.of("http", "https");

  public static String id(String value) {
    if (value == null
        || !value.matches(
            "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return UUID.fromString(value).toString();
  }

  public static void text(String value, int maximumCodePoints) {
    if (value == null
        || value.codePointCount(0, value.length()) > maximumCodePoints
        || !StandardCharsets.UTF_8.newEncoder().canEncode(value)
        || value
            .codePoints()
            .anyMatch(
                code ->
                    code == 0
                        || (code >= Character.MIN_SURROGATE && code <= Character.MAX_SURROGATE))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static String optionalText(String value, int maximumCodePoints) {
    if (value == null) {
      return null;
    }
    text(value, maximumCodePoints);
    String stripped = value.strip();
    return stripped.isEmpty() ? null : stripped;
  }

  public static String requiredBody(String value, int maximumCodePoints) {
    if (value == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    text(value, maximumCodePoints);
    String stripped = value.strip();
    if (stripped.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  public static String optionalReadableMarkdown(String value, int maximumChars) {
    if (value == null) {
      return null;
    }
    if (value.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(value)
        || value.codePoints().anyMatch(CaptureValidation::isSurrogate)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped = value.strip();
    if (stripped.isEmpty()) {
      return null;
    }
    if (stripped.length() > maximumChars) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  public static String normalizeTag(String raw) {
    if (raw == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped = raw.strip();
    if (stripped.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    text(stripped, MAX_TAG_CODE_POINTS);
    boolean invalidChar =
        stripped
            .codePoints()
            .anyMatch(code -> Character.isWhitespace(code) || Character.isISOControl(code));
    if (invalidChar) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  public static List<String> normalizeTags(List<String> raw) {
    if (raw == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, String> deduped = new LinkedHashMap<>();
    for (String entry : raw) {
      String normalized = normalizeTag(entry);
      deduped.putIfAbsent(normalized.toLowerCase(Locale.ROOT), normalized);
      if (deduped.size() > MAX_TAGS_PER_REQUEST) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return List.copyOf(new ArrayList<>(deduped.values()));
  }

  public static boolean safeSourceUrl(String value) {
    if (value == null
        || value.isEmpty()
        || value.length() > MAX_URL_LENGTH
        || value
            .codePoints()
            .anyMatch(
                code ->
                    Character.isWhitespace(code)
                        || Character.isISOControl(code)
                        || isSurrogate(code))) {
      return false;
    }
    try {
      URI uri = new URI(value);
      String scheme = uri.getScheme();
      return scheme != null
          && ALLOWED_SCHEMES.contains(scheme.toLowerCase(Locale.ROOT))
          && uri.getHost() != null
          && uri.getRawUserInfo() == null
          && uri.getPort() <= 65535;
    } catch (URISyntaxException _) {
      return false;
    }
  }

  public static String extractHostname(String sourceUrl) {
    if (sourceUrl == null) {
      return null;
    }
    String host = URI.create(sourceUrl).getHost();
    return host == null ? null : host.toLowerCase(Locale.ROOT);
  }

  public static String truncateCodePoints(String value, int maximumCodePoints) {
    if (value == null) {
      return null;
    }
    if (value.codePointCount(0, value.length()) <= maximumCodePoints) {
      return value;
    }
    return value.substring(0, value.offsetByCodePoints(0, maximumCodePoints));
  }

  private static boolean isSurrogate(int code) {
    return code >= Character.MIN_SURROGATE && code <= Character.MAX_SURROGATE;
  }
}
