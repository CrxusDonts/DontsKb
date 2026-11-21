package com.donts.backend.capture.infrastructure.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.capture.api.CaptureSearchApi.SearchHit;
import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

class CaptureSearchFlowTest {
  private static final Instant NOW = Instant.parse("2026-11-21T12:00:00Z");

  @Test
  void sanitizesLinkSnippetsStripsQueryFragmentsAndBoundsCodePoints() {
    CaptureSearchMapper mapper = mock(CaptureSearchMapper.class);
    CaptureSearchAdapter adapter = new CaptureSearchAdapter(mapper);

    CaptureSearchRow linkRow = new CaptureSearchRow();
    linkRow.setCaptureId("00000000-0000-4000-8000-000000000001");
    linkRow.setKind("link");
    linkRow.setRawText("https://example.com/secret?token=abc#sec");
    linkRow.setSourceUrl("https://example.com/secret?token=abc#sec");
    linkRow.setSourceHostname("example.com");
    linkRow.setSnapshotDescription("正文简介 " + "A".repeat(250));
    linkRow.setMatchedBy("raw");
    linkRow.setScore(1);
    linkRow.setUpdatedAt(NOW);

    CaptureSearchRow titleRow = new CaptureSearchRow();
    titleRow.setCaptureId("00000000-0000-4000-8000-000000000002");
    titleRow.setKind("note");
    titleRow.setTitle("超长标题 " + "测".repeat(350));
    titleRow.setRawText("普通正文");
    titleRow.setMatchedBy("title");
    titleRow.setScore(3);
    titleRow.setUpdatedAt(NOW);

    CaptureSearchRow enrichmentRow = new CaptureSearchRow();
    enrichmentRow.setCaptureId("00000000-0000-4000-8000-000000000003");
    enrichmentRow.setKind("image");
    enrichmentRow.setRawText("");
    enrichmentRow.setEnrichmentSummary("AI 总结了关键指标 example_key");
    enrichmentRow.setMatchedBy("note");
    enrichmentRow.setScore(2);
    enrichmentRow.setUpdatedAt(NOW);

    when(mapper.search(
            eq("owner-1"), eq("%example\\_key%"), any(), any(), any(), any(), any(), eq(20)))
        .thenReturn(List.of(linkRow, titleRow, enrichmentRow));

    List<SearchHit> hits = adapter.search("owner-1", "example_key", null, null, 20);
    verify(mapper)
        .search(eq("owner-1"), eq("%example\\_key%"), any(), any(), any(), any(), any(), eq(20));
    assertThat(hits).hasSize(3);

    SearchHit linkHit = hits.get(0);
    assertThat(linkHit.sourceUrl()).isEqualTo("https://example.com/secret");
    assertThat(linkHit.snippet()).doesNotContain("token=abc");
    assertThat(linkHit.snippet().codePointCount(0, linkHit.snippet().length()))
        .isLessThanOrEqualTo(180);

    SearchHit titleHit = hits.get(1);
    assertThat(titleHit.title().codePointCount(0, titleHit.title().length())).isEqualTo(300);

    SearchHit enrichmentHit = hits.get(2);
    assertThat(enrichmentHit.score()).isEqualTo(2);
    assertThat(enrichmentHit.matchedBy()).isEqualTo("note");
    assertThat(enrichmentHit.snippet()).contains("AI 总结");
  }

  @Test
  void rejectsInvalidQueriesAndBindsAllFiveCaptureTablesInMyBatisSql() {
    CaptureSearchMapper mapper = mock(CaptureSearchMapper.class);
    CaptureSearchAdapter adapter = new CaptureSearchAdapter(mapper);

    assertThatThrownBy(() -> adapter.search("owner-1", "   ", null, null, 20))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> adapter.search("owner-1", "ok", null, null, 102))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    Configuration cfg = new Configuration();
    cfg.setMapUnderscoreToCamelCase(true);
    cfg.addMapper(CaptureSearchMapper.class);

    MappedStatement ms = cfg.getMappedStatement(CaptureSearchMapper.class.getName() + ".search");
    Map<String, Object> params = new HashMap<>();
    params.put("ownerId", "owner-1");
    params.put("pattern", "%abc%");
    params.put("updatedAfter", NOW);
    SearchAfter after = new SearchAfter(2, NOW, "00000000-0000-4000-8000-000000000010", "capture");
    params.put("afterScore", after.score());
    params.put("afterUpdatedAt", after.updatedAt());
    params.put("afterId", after.id());
    params.put("afterType", after.type());
    params.put("limit", 25);

    BoundSql bound = ms.getBoundSql(params);
    String sql = bound.getSql();
    assertThat(sql)
        .contains("public.captures")
        .contains("public.capture_tags")
        .contains("public.capture_tag_links")
        .contains("public.capture_entries")
        .contains("public.capture_snapshots")
        .contains("public.capture_enrichments")
        .contains("ESCAPE '\\'")
        .contains("ORDER BY score DESC, updated_at DESC, capture_id ASC");
  }
}
