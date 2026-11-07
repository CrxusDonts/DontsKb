package com.donts.backend.knowledge.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.search.SearchService;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.infrastructure.persistence.search.SearchMapper;
import com.donts.backend.knowledge.infrastructure.persistence.search.SearchRow;
import com.donts.backend.knowledge.interfaces.http.search.SearchController;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class SearchFlowTest {
  /**
   * 唯一替换的外部边界；搜索应用流程和 HTTP 载荷映射均使用真实实现。
   */
  private final SearchMapper mapper = mock(SearchMapper.class);

  /**
   * 从固定可信账号上下文执行的真实搜索入口。
   */
  private final SearchController controller =
      new SearchController(new SearchService(mapper), () -> "alice");

  @Test
  void normalizesQueryAndMapsOwnedResultsWithoutLosingOrderOrRevision() {
    when(mapper.searchOwned("alice", "中文 Search", 3))
        .thenReturn(
            List.of(
                new SearchRow("document-2", "中文笔记", 4, Instant.parse("2026-11-07T02:00:00Z")),
                new SearchRow(
                    "document-1", "Search notes", 1, Instant.parse("2026-11-07T01:00:00Z"))));

    ApiResponse<List<DocumentSummary>> response = controller.search("  中文 Search  ", 3);

    assertThat(response.code()).isEqualTo("success");
    assertThat(response.desc()).isEqualTo("成功");
    assertThat(response.data())
        .containsExactly(
            new DocumentSummary("document-2", "中文笔记", 4, Instant.parse("2026-11-07T02:00:00Z")),
            new DocumentSummary(
                "document-1", "Search notes", 1, Instant.parse("2026-11-07T01:00:00Z")));
  }

  @Test
  void returnsEmptyDataWhenNoOwnedDocumentMatches() {
    when(mapper.searchOwned("alice", "不存在的词", 1)).thenReturn(List.of());

    assertThat(controller.search("不存在的词", 1).data()).isEmpty();
  }

  @Test
  void rejectsInvalidQueriesBeforeReadingStorage() {
    String[] invalidQueries = {
      null,
      "",
      "   ",
      "字".repeat(201),
      "含\n换行",
      "含\t制表符",
      "含" + (char) 0 + "空字符",
      "孤立" + (char) 0xD800,
      "孤立" + (char) 0xDC00
    };
    for (String query : invalidQueries) {
      assertThatThrownBy(() -> controller.search(query, 50))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
    verifyNoInteractions(mapper);
  }

  @Test
  void acceptsTwoHundredUnicodeCodePointsAndLiteralWildcardCharacters() {
    String query = "😀".repeat(197) + "%_\\";
    when(mapper.searchOwned("alice", query, 100))
        .thenReturn(
            List.of(
                new SearchRow("unicode-note", "边界笔记", 1, Instant.parse("2026-11-07T00:00:00Z"))));

    assertThat(controller.search(query, 100).data())
        .extracting(DocumentSummary::id)
        .containsExactly("unicode-note");
  }

  @Test
  void rejectsOutOfRangeLimitsBeforeReadingStorage() {
    for (int limit : new int[] {Integer.MIN_VALUE, 0, 101, Integer.MAX_VALUE}) {
      assertThatThrownBy(() -> controller.search("正常查询", limit))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
    verifyNoInteractions(mapper);
  }

  @Test
  void propagatesStorageFailureInsteadOfReportingNoMatches() {
    when(mapper.searchOwned("alice", "正常查询", 50))
        .thenThrow(new IllegalStateException("test-only storage failure"));

    assertThatThrownBy(() -> controller.search("正常查询", 50))
        .isInstanceOf(IllegalStateException.class);
  }
}
