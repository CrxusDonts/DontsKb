package com.donts.backend.application.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.application.search.dto.SearchItem;
import com.donts.backend.application.search.dto.SearchPage;
import com.donts.backend.application.search.dto.SearchQuery;
import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import java.time.Instant;
import java.util.List;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;

class GlobalSearchFlowTest {
  /**
   * 跨模块的真实只读边界用Mockito隔离，合并、游标和输入规则执行实际代码。
   */
  private final KnowledgeSearchApi documents = mock(KnowledgeSearchApi.class);

  /**
   * 收集搜索模块边界，不访问外部依赖。
   */
  private final CaptureSearchApi captures = mock(CaptureSearchApi.class);

  /**
   * 被测完整跨业务搜索流程。
   */
  private final GlobalSearchService service = new GlobalSearchService(documents, captures);

  @Test
  void mergesActualRankingAndUsesOneCursorForBothModulesWithoutOffsetPagination() {
    Instant now = Instant.parse("2026-11-07T00:00:00Z");
    KnowledgeSearchApi.SearchHit first =
        KnowledgeSearchApi.SearchHit.builder()
            .documentId("11111111-1111-4111-8111-111111111111")
            .title("same")
            .snippet("命中")
            .sourceBlockId(null)
            .matchedBy("title")
            .score(3)
            .updatedAt(now)
            .build();
    KnowledgeSearchApi.SearchHit second =
        KnowledgeSearchApi.SearchHit.builder()
            .documentId("22222222-2222-4222-8222-222222222222")
            .title("另一个")
            .snippet("same body")
            .sourceBlockId("p2")
            .matchedBy("body")
            .score(1)
            .updatedAt(now)
            .build();
    CaptureSearchApi.SearchHit capture =
        CaptureSearchApi.SearchHit.builder()
            .captureId("33333333-3333-4333-8333-333333333333")
            .kind("text")
            .title("same")
            .snippet("收集")
            .sourceUrl(null)
            .matchedBy("title")
            .score(3)
            .updatedAt(now.minusSeconds(1))
            .build();
    when(documents.search(eq("owner"), any()))
        .thenAnswer(
            call -> {
              KnowledgeSearchApi.Query query = call.getArgument(1);
              assertThat(query.q()).isEqualTo("same");
              assertThat(query.limit()).isEqualTo(3);
              return query.after() == null ? List.of(first, second) : List.of(second);
            });
    when(captures.search(eq("owner"), eq("same"), isNull(), any(), eq(3))).thenReturn(List.of());
    when(captures.search("owner", "same", null, null, 3)).thenReturn(List.of(capture));
    SearchPage initial =
        service.search(
            "owner",
            SearchQuery.builder()
                .q(" same ")
                .scope("all")
                .tag(null)
                .rootDocumentId(null)
                .updatedAfter(null)
                .limit(2)
                .cursor(null)
                .build());
    assertThat(initial.items()).extracting(SearchItem::type).containsExactly("document", "capture");
    assertThat(initial.nextCursor()).isNotBlank();
    SearchPage next =
        service.search(
            "owner",
            SearchQuery.builder()
                .q("same")
                .scope("all")
                .tag(null)
                .rootDocumentId(null)
                .updatedAfter(null)
                .limit(2)
                .cursor(initial.nextCursor())
                .build());
    assertThat(next.items())
        .extracting(SearchItem::documentId)
        .containsExactly(second.documentId());
    assertThat(next.nextCursor()).isNull();
    assertInvalid(
        () ->
            service.search(
                "another-owner",
                SearchQuery.builder()
                    .q("same")
                    .scope("all")
                    .tag(null)
                    .rootDocumentId(null)
                    .updatedAfter(null)
                    .limit(2)
                    .cursor(initial.nextCursor())
                    .build()));
    assertInvalid(
        () ->
            service.search(
                "owner",
                SearchQuery.builder()
                    .q("different")
                    .scope("all")
                    .tag(null)
                    .rootDocumentId(null)
                    .updatedAfter(null)
                    .limit(2)
                    .cursor(initial.nextCursor())
                    .build()));
  }

  @Test
  void documentOnlyFiltersActuallyExcludeCapturesAndForwardTheWholeFilter() {
    when(documents.search(eq("owner"), any()))
        .thenAnswer(
            call -> {
              KnowledgeSearchApi.Query query = call.getArgument(1);
              assertThat(query.tag()).isEqualTo("Java");
              assertThat(query.rootDocumentId()).isEqualTo("11111111-1111-4111-8111-111111111111");
              assertThat(query.updatedAfter()).isEqualTo(Instant.EPOCH);
              return List.of();
            });
    SearchPage result =
        service.search(
            "owner",
            SearchQuery.builder()
                .q("same")
                .scope("all")
                .tag(" Java ")
                .rootDocumentId("11111111-1111-4111-8111-111111111111")
                .updatedAfter(Instant.EPOCH)
                .limit(20)
                .cursor(null)
                .build());
    assertThat(result.items()).isEmpty();
    verify(captures, never()).search(any(), any(), any(), any(), anyInt());
    assertInvalid(
        () ->
            service.search(
                "owner",
                SearchQuery.builder()
                    .q("same")
                    .scope("captures")
                    .tag("Java")
                    .rootDocumentId(null)
                    .updatedAfter(null)
                    .limit(20)
                    .cursor(null)
                    .build()));
  }

  @Test
  void rejectsMalformedCursorAndUnboundedOrInvalidQueriesBeforeCallingDependencies() {
    for (String cursor : List.of("not+base64!", "e30", "x".repeat(1025))) {
      assertInvalid(
          () ->
              service.search(
                  "owner",
                  SearchQuery.builder()
                      .q("same")
                      .scope("all")
                      .tag(null)
                      .rootDocumentId(null)
                      .updatedAfter(null)
                      .limit(20)
                      .cursor(cursor)
                      .build()));
    }
    for (String query :
        List.of(" ", "x".repeat(201), "bad\u0000value", String.valueOf((char) 0xD800))) {
      assertInvalid(
          () ->
              service.search(
                  "owner",
                  SearchQuery.builder()
                      .q(query)
                      .scope("all")
                      .tag(null)
                      .rootDocumentId(null)
                      .updatedAfter(null)
                      .limit(20)
                      .cursor(null)
                      .build()));
    }
    assertInvalid(
        () ->
            service.search(
                "owner",
                SearchQuery.builder()
                    .q("same")
                    .scope("unknown")
                    .tag(null)
                    .rootDocumentId(null)
                    .updatedAfter(null)
                    .limit(20)
                    .cursor(null)
                    .build()));
    assertInvalid(
        () ->
            service.search(
                "owner",
                SearchQuery.builder()
                    .q("same")
                    .scope("all")
                    .tag(null)
                    .rootDocumentId(null)
                    .updatedAfter(null)
                    .limit(101)
                    .cursor(null)
                    .build()));
    verify(documents, never()).search(any(), any());
    verify(captures, never()).search(any(), any(), any(), any(), anyInt());
  }

  private void assertInvalid(ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }
}
