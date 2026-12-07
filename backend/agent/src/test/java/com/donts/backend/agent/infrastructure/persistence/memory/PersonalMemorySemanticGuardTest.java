package com.donts.backend.agent.infrastructure.persistence.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.embedding.dto.QueryEmbeddings;
import com.donts.backend.agent.application.embedding.port.QueryEmbeddingResolver;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.SemanticDuplicateMatch;
import com.donts.backend.agent.application.memory.port.PersonalMemorySemanticGuard;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class PersonalMemorySemanticGuardTest {
  private static final String OWNER = "owner-1";
  private static final String FINGERPRINT = "fp-1536";
  private static final Instant NOW = Instant.parse("2026-12-07T12:00:00Z");

  private final QueryEmbeddingResolver queryEmbeddings = mock(QueryEmbeddingResolver.class);
  private final HybridMemorySearchMapper hybridMapper = mock(HybridMemorySearchMapper.class);
  private final PersonalMemoryMapper memoryMapper = mock(PersonalMemoryMapper.class);
  private final PgvectorPersonalMemorySemanticGuard guard =
      new PgvectorPersonalMemorySemanticGuard(queryEmbeddings, hybridMapper, memoryMapper, null);

  @Test
  void returnsClosestNearDuplicateWithDifferentPreferenceKeyAndEnablesRelaxedHnswScan() {
    PreferenceEvidence candidate =
        new PreferenceEvidence("技术写作风格", "博客", "写技术文章时避免空泛套话，直接给结论与代码示例。", null);
    QueryEmbeddings embeddings =
        new QueryEmbeddings(FINGERPRINT, 1536, List.of(new float[] {1.0f}));
    when(queryEmbeddings.embedQueries(eq(OWNER), anyList())).thenReturn(Optional.of(embeddings));
    when(hybridMapper.searchDenseMemories(
            eq(OWNER),
            eq(FINGERPRINT),
            eq(1536),
            eq("[1.0]"),
            eq(PersonalMemorySemanticGuard.MAX_DEDUP_COSINE_DISTANCE),
            eq(PgvectorPersonalMemorySemanticGuard.DEDUP_CANDIDATE_LIMIT)))
        .thenReturn(List.of(new RankedCandidate("mem-existing", NOW)));
    String otherKey = PreferenceValidator.preferenceKey("写作风格", null);
    ActiveMemoryMatchRow existingRow =
        ActiveMemoryMatchRow.builder()
            .id("mem-existing")
            .revision(3L)
            .preferenceKey(otherKey)
            .topic("写作风格")
            .scope(null)
            .content("写技术博客时先给结论和代码，不要使用空泛套话。")
            .build();
    when(memoryMapper.activeMatchesByIds(OWNER, List.of("mem-existing")))
        .thenReturn(List.of(existingRow));

    Optional<SemanticDuplicateMatch> match = guard.findNearDuplicate(OWNER, candidate);

    assertThat(match).isPresent();
    assertThat(match.get().id()).isEqualTo("mem-existing");
    assertThat(match.get().revision()).isEqualTo(3L);
    assertThat(match.get().topic()).isEqualTo("写作风格");
    assertThat(match.get().contentExcerpt()).contains("先给结论和代码");
    verify(hybridMapper).enableRelaxedHnswScan();
  }

  @Test
  void bypassesExactSamePreferenceKeyAndSkipsRelaxedScanForNonHnswDimension() {
    PreferenceEvidence candidate = new PreferenceEvidence("周报", "周报", "先列风险再列进展。", null);
    String sameKey = PreferenceValidator.candidatePreferenceKey(candidate);
    QueryEmbeddings embeddings = new QueryEmbeddings("fp-512", 512, List.of(new float[] {0.5f}));
    when(queryEmbeddings.embedQueries(eq(OWNER), anyList())).thenReturn(Optional.of(embeddings));
    when(hybridMapper.searchDenseMemories(
            eq(OWNER),
            eq("fp-512"),
            eq(512),
            eq("[0.5]"),
            eq(PersonalMemorySemanticGuard.MAX_DEDUP_COSINE_DISTANCE),
            eq(PgvectorPersonalMemorySemanticGuard.DEDUP_CANDIDATE_LIMIT)))
        .thenReturn(List.of(new RankedCandidate("mem-same-key", NOW)));
    ActiveMemoryMatchRow sameKeyRow =
        ActiveMemoryMatchRow.builder()
            .id("mem-same-key")
            .revision(2L)
            .preferenceKey(sameKey)
            .topic("周报")
            .scope("周报")
            .content("周报先列风险。")
            .build();
    when(memoryMapper.activeMatchesByIds(OWNER, List.of("mem-same-key")))
        .thenReturn(List.of(sameKeyRow));

    Optional<SemanticDuplicateMatch> match = guard.findNearDuplicate(OWNER, candidate);

    assertThat(match).isEmpty();
    verify(hybridMapper, never()).enableRelaxedHnswScan();
  }

  @Test
  void returnsEmptyWhenDenseSearchFindsNoHitWithinThreshold() {
    PreferenceEvidence candidate = new PreferenceEvidence("代码规范", null, "Java 禁止使用 var。", null);
    QueryEmbeddings embeddings =
        new QueryEmbeddings(FINGERPRINT, 1536, List.of(new float[] {1.0f}));
    when(queryEmbeddings.embedQueries(eq(OWNER), anyList())).thenReturn(Optional.of(embeddings));
    when(hybridMapper.searchDenseMemories(
            anyString(), anyString(), anyInt(), anyString(), anyDouble(), anyInt()))
        .thenReturn(List.of());

    Optional<SemanticDuplicateMatch> match = guard.findNearDuplicate(OWNER, candidate);

    assertThat(match).isEmpty();
    verify(memoryMapper, never()).activeMatchesByIds(anyString(), anyList());
  }

  @Test
  void degradesGracefullyWhenEmbeddingIsUnavailableOrThrows() {
    PreferenceEvidence candidate = new PreferenceEvidence("写作", null, "保持简洁。", null);

    PgvectorPersonalMemorySemanticGuard disabledGuard =
        new PgvectorPersonalMemorySemanticGuard(null, hybridMapper, memoryMapper, null);
    assertThat(disabledGuard.findNearDuplicate(OWNER, candidate)).isEmpty();
    verifyNoInteractions(hybridMapper, memoryMapper);

    when(queryEmbeddings.embedQueries(eq(OWNER), anyList())).thenReturn(Optional.empty());
    assertThat(guard.findNearDuplicate(OWNER, candidate)).isEmpty();
    verifyNoInteractions(hybridMapper, memoryMapper);

    when(queryEmbeddings.embedQueries(eq(OWNER), anyList()))
        .thenThrow(new IllegalStateException("embedding upstream down"));
    assertThat(guard.findNearDuplicate(OWNER, candidate)).isEmpty();
    verifyNoInteractions(hybridMapper, memoryMapper);
  }

  @Test
  void degradesGracefullyWhenDenseLookupThrows() {
    PreferenceEvidence candidate = new PreferenceEvidence("写作", null, "保持简洁。", null);
    QueryEmbeddings embeddings =
        new QueryEmbeddings(FINGERPRINT, 1536, List.of(new float[] {1.0f}));
    when(queryEmbeddings.embedQueries(eq(OWNER), anyList())).thenReturn(Optional.of(embeddings));
    when(hybridMapper.searchDenseMemories(
            anyString(), anyString(), anyInt(), anyString(), anyDouble(), anyInt()))
        .thenThrow(new RuntimeException("pgvector temporarily unavailable"));

    assertThat(guard.findNearDuplicate(OWNER, candidate)).isEmpty();
    verify(memoryMapper, never()).activeMatchesByIds(any(), any());
  }
}
