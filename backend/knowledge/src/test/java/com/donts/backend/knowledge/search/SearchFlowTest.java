package com.donts.backend.knowledge.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.Query;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.SearchHit;
import com.donts.backend.knowledge.application.search.AdvancedDocumentSearch;
import com.donts.backend.knowledge.infrastructure.persistence.search.SearchMapper;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class SearchFlowTest {
  /** 模拟搜索查询，保留查询校验与字面包含模式映射。 */
  private final SearchMapper mapper = mock(SearchMapper.class);

  /** 高级文档搜索适配层，验证转义包含模式与参数透传。 */
  private final AdvancedDocumentSearch advancedSearch = new AdvancedDocumentSearch(mapper);

  @Test
  void returnsEmptyListWhenNoOwnedDocumentMatches() {
    when(mapper.detailed("alice", "不存在的词", "%不存在的词%", null, null, null, null, 1))
        .thenReturn(List.of());

    assertThat(advancedSearch.search("alice", Query.builder().q("不存在的词").limit(1).build()))
        .isEmpty();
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
      assertThatThrownBy(
              () -> advancedSearch.search("alice", Query.builder().q(query).limit(50).build()))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
    verifyNoInteractions(mapper);
  }

  @Test
  void acceptsTwoHundredUnicodeCodePointsAndLiteralWildcardCharacters() {
    String query = "😀".repeat(197) + "%_\\";
    String expectedPattern = "%" + "😀".repeat(197) + "\\%\\_\\\\%";
    SearchHit hit =
        SearchHit.builder()
            .documentId("unicode-note")
            .title("边界笔记")
            .snippet(query)
            .matchedBy("title")
            .score(3)
            .updatedAt(Instant.parse("2026-11-07T00:00:00Z"))
            .build();
    when(mapper.detailed("alice", query, expectedPattern, null, null, null, null, 100))
        .thenReturn(List.of(hit));

    assertThat(advancedSearch.search("alice", Query.builder().q(query).limit(100).build()))
        .extracting(SearchHit::documentId)
        .containsExactly("unicode-note");
    verify(mapper).detailed("alice", query, expectedPattern, null, null, null, null, 100);
  }

  @Test
  void escapesBackslashesWildcardsUpperCaseEnglishAndChineseForDetailedSearch() {
    String raw = "  MixCase\\100%_中文  ";
    String normalized = "MixCase\\100%_中文";
    String expectedPattern = "%mixcase\\\\100\\%\\_中文%";
    SearchHit hit =
        SearchHit.builder()
            .documentId("doc-1")
            .title("MixCase")
            .snippet("MixCase\\100%_中文")
            .sourceBlockId("blk-1")
            .matchedBy("body")
            .score(1)
            .updatedAt(Instant.parse("2026-11-07T03:00:00Z"))
            .build();
    when(mapper.detailed("alice", normalized, expectedPattern, "Java", null, null, null, 10))
        .thenReturn(List.of(hit));

    Query advancedQuery = Query.builder().q(raw).tag("Java").limit(10).build();
    assertThat(advancedSearch.search("alice", advancedQuery)).containsExactly(hit);
    verify(mapper).detailed("alice", normalized, expectedPattern, "Java", null, null, null, 10);
  }

  @Test
  void rejectsOutOfRangeLimitsBeforeReadingStorage() {
    for (int limit : new int[] {Integer.MIN_VALUE, 0, 102, Integer.MAX_VALUE}) {
      assertThatThrownBy(
              () -> advancedSearch.search("alice", Query.builder().q("正常查询").limit(limit).build()))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
    verifyNoInteractions(mapper);
  }

  @Test
  void propagatesStorageFailureInsteadOfReportingNoMatches() {
    when(mapper.detailed("alice", "正常查询", "%正常查询%", null, null, null, null, 50))
        .thenThrow(new IllegalStateException("test-only storage failure"));

    assertThatThrownBy(
            () -> advancedSearch.search("alice", Query.builder().q("正常查询").limit(50).build()))
        .isInstanceOf(IllegalStateException.class);
  }
}
