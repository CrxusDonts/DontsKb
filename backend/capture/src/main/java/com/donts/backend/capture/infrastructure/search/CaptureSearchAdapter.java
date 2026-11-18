package com.donts.backend.capture.infrastructure.search;

import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.common.dto.SearchResourceType;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class CaptureSearchAdapter implements CaptureSearchApi {
  /**
   * 卡片标题命中的匹配字段标识。
   */
  private static final String MATCHED_BY_TITLE = "title";

  /**
   * 卡片备注命中的匹配字段标识。
   */
  private static final String MATCHED_BY_NOTE = "note";

  /**
   * 卡片正文或来源命中的匹配字段标识。
   */
  private static final String MATCHED_BY_RAW = "raw";

  /**
   * 只读、按实际 owner 与回收状态限定的字面搜索 SQL 边界。
   */
  private final CaptureSearchMapper mapper;

  @Override
  public List<SearchHit> search(
      String ownerId, String q, Instant updatedAfter, SearchAfter after, int limit) {
    // 1. 候选上限包含调用方探测下一页的一条，不接受无界读取或未经校验的排序边界。
    CaptureInput.text(q, 200);
    String query = q.strip();
    if (query.isEmpty() || limit < 1 || limit > 101) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (after != null) {
      CaptureInput.id(after.id());
      if (after.score() < 1
          || after.score() > 3
          || after.updatedAt() == null
          || !List.of(SearchResourceType.CAPTURE.getCode(), SearchResourceType.DOCUMENT.getCode())
              .contains(after.type())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }

    // 2. 构造字面小写包含模式以命中 pg_trgm GIN 索引，同时保持通配符字面精确匹配与码点截断语义。
    String pattern = containsPattern(query);
    List<CaptureSearchRow> rows =
        mapper.search(ownerId, query, pattern, updatedAfter, after, limit);
    return rows.stream().map(this::searchHit).toList();
  }

  private static String containsPattern(String query) {
    String escaped =
        query
            .toLowerCase(Locale.ROOT)
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_");
    return "%" + escaped + "%";
  }

  private SearchHit searchHit(CaptureSearchRow row) {
    String sourceUrl = null;
    if (row.getSourceUrl() != null) {
      URI uri = URI.create(row.getSourceUrl());
      sourceUrl = uri.getScheme() + "://" + uri.getRawAuthority() + uri.getRawPath();
    }
    String title = displayTitle(row, sourceUrl);
    String matchedBy;
    String snippet;
    if (row.getScore() == 3) {
      matchedBy = MATCHED_BY_TITLE;
      snippet = row.getUserTitle();
    } else if (row.getScore() == 2) {
      matchedBy = MATCHED_BY_NOTE;
      snippet = row.getNote();
    } else {
      matchedBy = MATCHED_BY_RAW;
      snippet =
          CaptureKind.LINK.getCode().equals(row.getKind()) && sourceUrl != null
              ? sourceUrl
              : row.getRawText();
    }
    if (snippet.codePointCount(0, snippet.length()) > 180) {
      snippet = snippet.substring(0, snippet.offsetByCodePoints(0, 180));
    }
    return SearchHit.builder()
        .captureId(row.getId())
        .kind(row.getKind())
        .title(title)
        .snippet(snippet)
        .sourceUrl(sourceUrl)
        .matchedBy(matchedBy)
        .score(row.getScore())
        .updatedAt(row.getUpdatedAt())
        .build();
  }

  private String displayTitle(CaptureSearchRow row, String sourceUrl) {
    String title = row.getUserTitle();
    if (title == null) {
      title =
          CaptureKind.LINK.getCode().equals(row.getKind()) && sourceUrl != null
              ? sourceUrl
              : row.getRawText()
                  .lines()
                  .map(String::strip)
                  .filter(line -> !line.isEmpty())
                  .findFirst()
                  .orElse(Capture.UNTITLED_DISPLAY_TITLE);
    }
    if (title.codePointCount(0, title.length()) > 300) {
      title = title.substring(0, title.offsetByCodePoints(0, 300));
    }
    return title;
  }
}
