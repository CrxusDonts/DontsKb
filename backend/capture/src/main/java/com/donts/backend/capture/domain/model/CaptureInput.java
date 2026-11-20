package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * 创建收集的已校验不可变输入；原文保留原样，用户标题和备注去除两端空白。
 *
 * @param clientOperationId 账号内唯一的创建操作号
 * @param rawText           最多 20000 码点的原始材料，可在提供链接或资源时为空
 * @param source            真实收集入口
 * @param sourceUrl         安全的 HTTP(S) 来源，无凭据且不访问远程
 * @param userTitle         用户标题，null 表示未指定
 * @param note              用户备注，null 表示未指定
 * @param assetIds          不重复且有序的至多二十个私有资源标识
 * @param tags              至多二十个已规范化且忽略大小写去重的卡片标签
 */
public record CaptureInput(
    String clientOperationId,
    String rawText,
    CaptureSource source,
    String sourceUrl,
    String userTitle,
    String note,
    List<String> assetIds,
    List<String> tags) {
  public CaptureInput(
      String clientOperationId,
      String rawText,
      CaptureSource source,
      String sourceUrl,
      String userTitle,
      String note,
      List<String> assetIds) {
    this(clientOperationId, rawText, source, sourceUrl, userTitle, note, assetIds, List.of());
  }

  public CaptureInput {
    clientOperationId = id(clientOperationId);
    text(rawText, 20_000);
    if (source == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    userTitle = optionalText(userTitle, 300);
    note = optionalText(note, 10_000);
    if (sourceUrl != null) {
      sourceUrl = sourceUrl.strip();
      if (!safeSourceUrl(sourceUrl)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } else if (safeSourceUrl(rawText.strip())) {
      sourceUrl = rawText.strip();
    }
    assetIds = assetIds == null ? List.of() : assetIds.stream().map(CaptureInput::id).toList();
    tags = normalizeTags(tags == null ? List.of() : tags);
    if (assetIds.size() > 20
        || new HashSet<>(assetIds).size() != assetIds.size()
        || (rawText.isBlank() && sourceUrl == null && assetIds.isEmpty())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static String normalizeTag(String raw) {
    if (raw == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped = raw.strip();
    if (stripped.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    text(stripped, 50);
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
      if (deduped.size() > 20) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return List.copyOf(new ArrayList<>(deduped.values()));
  }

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

  public static boolean safeSourceUrl(String value) {
    if (value == null
        || value.isEmpty()
        || value.length() > 4096
        || value
            .codePoints()
            .anyMatch(
                code ->
                    Character.isWhitespace(code)
                        || Character.isISOControl(code)
                        || (code >= Character.MIN_SURROGATE && code <= Character.MAX_SURROGATE))) {
      return false;
    }
    try {
      URI uri = new URI(value);
      String scheme = uri.getScheme();
      return scheme != null
          && List.of("http", "https").contains(scheme.toLowerCase(Locale.ROOT))
          && uri.getHost() != null
          && uri.getRawUserInfo() == null
          && uri.getPort() <= 65535;
    } catch (URISyntaxException _) {
      return false;
    }
  }
}
