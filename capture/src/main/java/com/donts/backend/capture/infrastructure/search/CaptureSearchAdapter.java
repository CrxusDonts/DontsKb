package com.donts.backend.capture.infrastructure.search;

import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class CaptureSearchAdapter implements CaptureSearchApi {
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
          || !List.of("capture", "document").contains(after.type())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }

    // 2. 返回排序后的实际命中，摘要保持码点边界，来源不携带 query 或 fragment。
    return mapper.search(ownerId, query, updatedAfter, after, limit).stream()
        .map(
            row -> {
              String sourceUrl = null;
              if (row.getSourceUrl() != null) {
                URI uri = URI.create(row.getSourceUrl());
                sourceUrl = uri.getScheme() + "://" + uri.getRawAuthority() + uri.getRawPath();
              }
              String title = row.getUserTitle();
              if (title == null) {
                title =
                    "link".equals(row.getKind()) && sourceUrl != null
                        ? sourceUrl
                        : row.getRawText()
                            .lines()
                            .map(String::strip)
                            .filter(line -> !line.isEmpty())
                            .findFirst()
                            .orElse("无标题卡片");
              }
              if (title.codePointCount(0, title.length()) > 300) {
                title = title.substring(0, title.offsetByCodePoints(0, 300));
              }
              String matchedBy;
              String snippet;
              if (row.getScore() == 3) {
                matchedBy = "title";
                snippet = row.getUserTitle();
              } else if (row.getScore() == 2) {
                matchedBy = "note";
                snippet = row.getNote();
              } else {
                matchedBy = "raw";
                snippet =
                    "link".equals(row.getKind()) && sourceUrl != null
                        ? sourceUrl
                        : row.getRawText();
              }
              if (snippet.codePointCount(0, snippet.length()) > 180) {
                snippet = snippet.substring(0, snippet.offsetByCodePoints(0, 180));
              }
              return new SearchHit(
                  row.getId(),
                  row.getKind(),
                  title,
                  snippet,
                  sourceUrl,
                  matchedBy,
                  row.getScore(),
                  row.getUpdatedAt());
            })
        .toList();
  }
}
