package com.donts.backend.capture.infrastructure.search;

import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 收集箱公开检索服务实现，在独立归属和边界校验后投影为跨模块安全命中结构。
 */
@Component
@RequiredArgsConstructor
public class CaptureSearchAdapter implements CaptureSearchApi {
  /**
   * 允许的单字面搜索查询最大码点数。
   */
  private static final int MAX_QUERY_CODE_POINTS = 200;

  /**
   * 返回标题的最大码点数。
   */
  private static final int MAX_TITLE_CODE_POINTS = 300;

  /**
   * 返回摘要的最大码点数。
   */
  private static final int MAX_SNIPPET_CODE_POINTS = 180;

  /**
   * 允许的候选返回最大条数。
   */
  private static final int MAX_LIMIT = 101;

  /**
   * 底层收集全文/标签/追记/快照/AI理解检索 Mapper。
   */
  private final CaptureSearchMapper mapper;

  @Override
  @Transactional(readOnly = true)
  public List<SearchHit> search(
      String ownerId, String q, Instant updatedAfter, SearchAfter after, int limit) {
    if (ownerId == null || ownerId.isBlank() || limit < 1 || limit > MAX_LIMIT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalizedQuery = normalizeQuery(q);
    String pattern = containsPattern(normalizedQuery);
    List<CaptureSearchRow> rows =
        mapper.search(
            ownerId,
            pattern,
            updatedAfter,
            after == null ? null : after.score(),
            after == null ? null : after.updatedAt(),
            after == null ? null : after.id(),
            after == null ? null : after.type(),
            limit);
    if (rows.isEmpty()) {
      return List.of();
    }
    String lowerQuery = normalizedQuery.toLowerCase(Locale.ROOT);
    List<SearchHit> hits = new ArrayList<>(rows.size());
    for (CaptureSearchRow row : rows) {
      SearchHit.SearchHitBuilder builder = SearchHit.builder();
      builder.captureId(row.getCaptureId());
      builder.kind(row.getKind());
      builder.title(resolveDisplayTitle(row));
      builder.snippet(resolveSnippet(row, lowerQuery));
      builder.sourceUrl(stripQueryAndFragment(row.getSourceUrl()));
      builder.matchedBy(row.getMatchedBy());
      builder.score(row.getScore());
      builder.updatedAt(row.getUpdatedAt());
      SearchHit hit = builder.build();
      hits.add(hit);
    }
    return List.copyOf(hits);
  }

  private static String normalizeQuery(String q) {
    if (q == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped = q.strip();
    if (stripped.isEmpty()
        || stripped.codePointCount(0, stripped.length()) > MAX_QUERY_CODE_POINTS
        || stripped.codePoints().anyMatch(Character::isISOControl)
        || !StandardCharsets.UTF_8.newEncoder().canEncode(stripped)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  private static String containsPattern(String q) {
    String escaped =
        q.toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    return "%" + escaped + "%";
  }

  private static String resolveDisplayTitle(CaptureSearchRow row) {
    if (row.getTitle() != null && !row.getTitle().isBlank()) {
      return truncate(row.getTitle().strip(), MAX_TITLE_CODE_POINTS);
    }
    if (row.getSnapshotTitle() != null && !row.getSnapshotTitle().isBlank()) {
      return truncate(row.getSnapshotTitle().strip(), MAX_TITLE_CODE_POINTS);
    }
    if (row.getRawText() != null && !row.getRawText().isBlank()) {
      String firstLine =
          row.getRawText()
              .lines()
              .map(String::strip)
              .filter(s -> !s.isEmpty())
              .findFirst()
              .orElse("");
      if (!firstLine.isEmpty()) {
        String safe =
            Objects.equals(row.getKind(), CaptureKind.LINK.getCode())
                ? safeUrlOrText(firstLine)
                : firstLine;
        return truncate(safe, MAX_TITLE_CODE_POINTS);
      }
    }
    String strippedUrl = stripQueryAndFragment(row.getSourceUrl());
    if (strippedUrl != null) {
      return truncate(strippedUrl, MAX_TITLE_CODE_POINTS);
    }
    return Capture.UNTITLED_DISPLAY_TITLE;
  }

  private static String resolveSnippet(CaptureSearchRow row, String lowerQuery) {
    String candidate =
        switch (row.getScore()) {
          case 3 -> firstMatching(lowerQuery, row.getTitle(), row.getSnapshotTitle());
          case 2 ->
              firstMatching(
                  lowerQuery,
                  row.getMatchedEntry(),
                  row.getMatchedTag(),
                  row.getEnrichmentSummary(),
                  row.getImageCaption());
          default ->
              firstMatching(
                  lowerQuery,
                  sanitizeRawCandidate(row),
                  row.getSnapshotDescription(),
                  row.getSnapshotMarkdown(),
                  row.getSourceHostname());
        };
    String normalized = candidate == null ? "" : candidate.replaceAll("\\s+", " ").strip();
    return truncate(normalized, MAX_SNIPPET_CODE_POINTS);
  }

  private static String sanitizeRawCandidate(CaptureSearchRow row) {
    String raw = row.getRawText();
    if (raw == null || raw.isBlank()) {
      return null;
    }
    if (CaptureKind.LINK.getCode().equals(row.getKind())) {
      return safeUrlOrText(raw);
    }
    return raw;
  }

  private static String safeUrlOrText(String candidate) {
    String stripped = candidate.strip();
    String lower = stripped.toLowerCase(Locale.ROOT);
    if (lower.startsWith("http://") || lower.startsWith("https://")) {
      String safe = stripQueryAndFragment(stripped);
      return safe == null ? CaptureValidation.extractHostname(stripped) : safe;
    }
    return stripped;
  }

  private static String firstMatching(String lowerQuery, String... candidates) {
    String firstNonBlank = null;
    for (String candidate : candidates) {
      if (candidate == null || candidate.isBlank()) {
        continue;
      }
      if (firstNonBlank == null) {
        firstNonBlank = candidate;
      }
      if (candidate.toLowerCase(Locale.ROOT).contains(lowerQuery)) {
        return candidate;
      }
    }
    return firstNonBlank;
  }

  private static String stripQueryAndFragment(String rawUrl) {
    if (rawUrl == null || rawUrl.isBlank()) {
      return null;
    }
    try {
      URI parsed = new URI(rawUrl.strip());
      URI clean = new URI(parsed.getScheme(), parsed.getAuthority(), parsed.getPath(), null, null);
      return clean.toString();
    } catch (URISyntaxException _) {
      return null;
    }
  }

  private static String truncate(String value, int maxCodePoints) {
    if (value == null) {
      return "";
    }
    if (value.codePointCount(0, value.length()) <= maxCodePoints) {
      return value;
    }
    int end = value.offsetByCodePoints(0, maxCodePoints);
    return value.substring(0, end);
  }
}
