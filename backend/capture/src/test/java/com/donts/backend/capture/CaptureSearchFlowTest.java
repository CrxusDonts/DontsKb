package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.capture.infrastructure.search.CaptureSearchAdapter;
import com.donts.backend.capture.infrastructure.search.CaptureSearchMapper;
import com.donts.backend.capture.infrastructure.search.CaptureSearchRow;
import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.common.error.BusinessException;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

class CaptureSearchFlowTest {
  @Test
  void returnsBoundedPublicSearchHitWithoutPrivateSourceQueryAndEscapesWildcards() {
    CaptureSearchMapper mapper = mock(CaptureSearchMapper.class);
    Instant time = Instant.parse("2026-11-07T08:00:00Z");
    SearchAfter after =
        new SearchAfter(3, time, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "document");
    CaptureSearchRow row = new CaptureSearchRow();
    row.setId("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    row.setKind("link");
    row.setRawText("https://example.com/article?credential=private#fragment");
    row.setSourceUrl(row.getRawText());
    row.setUpdatedAt(time);
    row.setScore(1);
    when(mapper.search("alice", "%_\\AbC", "%\\%\\_\\\\abc%", null, after, 101))
        .thenReturn(List.of(row));

    List<CaptureSearchApi.SearchHit> result =
        new CaptureSearchAdapter(mapper).search("alice", " %_\\AbC ", null, after, 101);

    verify(mapper).search("alice", "%_\\AbC", "%\\%\\_\\\\abc%", null, after, 101);
    assertThat(result).hasSize(1);
    assertThat(result.getFirst().title()).isEqualTo("https://example.com/article");
    assertThat(result.getFirst().sourceUrl()).isEqualTo("https://example.com/article");
    assertThat(result.getFirst().snippet()).doesNotContain("credential", "fragment");
    assertThat(result.getFirst().matchedBy()).isEqualTo("raw");
  }

  @Test
  void validatesActualCandidateBudgetAndUsesUnicodeCodePointSnippetLength() {
    CaptureSearchMapper mapper = mock(CaptureSearchMapper.class);
    CaptureSearchAdapter service = new CaptureSearchAdapter(mapper);
    assertThatThrownBy(() -> service.search("alice", "x", null, null, 102))
        .isInstanceOf(BusinessException.class);
    CaptureSearchRow row = new CaptureSearchRow();
    row.setId("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    row.setKind("note");
    row.setRawText("原文");
    row.setNote("😀".repeat(200));
    row.setScore(2);
    row.setUpdatedAt(Instant.parse("2026-11-07T08:00:00Z"));
    when(mapper.search("alice", "😀", "%😀%", null, null, 1)).thenReturn(List.of(row));

    CaptureSearchApi.SearchHit hit = service.search("alice", "😀", null, null, 1).getFirst();

    assertThat(hit.snippet().codePointCount(0, hit.snippet().length())).isEqualTo(180);
    assertThat(hit.matchedBy()).isEqualTo("note");
  }

  @Test
  void searchMapperUsesLikeEscapeClausesForTrgmIndexesAndRetainsHostnameMatch() {
    Configuration configuration = new Configuration();
    configuration.addMapper(CaptureSearchMapper.class);
    Map<String, Object> params = new HashMap<>();
    params.put("ownerId", "alice");
    params.put("q", "a\\b%c_d");
    params.put("pattern", "%a\\\\b\\%c\\_d%");
    params.put("updatedAfter", null);
    params.put("after", null);
    params.put("limit", 10);
    String sql =
        configuration
            .getMappedStatement(CaptureSearchMapper.class.getName() + ".search")
            .getBoundSql(params)
            .getSql();
    assertThat(sql)
        .contains("lower(COALESCE(c.user_title, '')) LIKE ? ESCAPE '\\'")
        .contains("lower(COALESCE(c.note, '')) LIKE ? ESCAPE '\\'")
        .contains("lower(c.raw_text) LIKE ? ESCAPE '\\'")
        .contains("lower(COALESCE(c.source_hostname, '')) LIKE ? ESCAPE '\\'");
  }
}
