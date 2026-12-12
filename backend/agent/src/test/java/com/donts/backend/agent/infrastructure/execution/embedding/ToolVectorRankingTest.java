package com.donts.backend.agent.infrastructure.execution.embedding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.embedding.EmbeddingConfigResolver;
import com.donts.backend.agent.application.embedding.dto.*;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.infrastructure.persistence.embedding.ToolSimilarityMapper;
import java.util.*;
import org.junit.jupiter.api.Test;

class ToolVectorRankingTest {
  private final EmbeddingConfigResolver configs = mock(EmbeddingConfigResolver.class);
  private final EmbeddingClient client = mock(EmbeddingClient.class);
  private final ToolSimilarityMapper mapper = mock(ToolSimilarityMapper.class);
  private final ToolVectorRanking ranking = new ToolVectorRanking(configs, client, mapper);
  private final Map<String, String> docs = Map.of("a", "目录");
  private final EmbeddingBatchResult batch =
      new EmbeddingBatchResult(List.of(new float[] {1, 0}), 2);

  private void enable(String owner, String model) {
    var conf =
        ResolvedEmbeddingConfig.builder()
            .ownerId(owner)
            .apiStyle(EmbeddingApiStyle.OPENAI)
            .modelName(model)
            .build();
    when(configs.resolveActive(owner)).thenReturn(Optional.of(conf));
    when(client.embedQueriesCached(eq(owner), eq(conf), anyList())).thenReturn(Optional.of(batch));
  }

  @Test
  void isolatesOwnerModelAndToolContentButReusesStableEmbeddings() {
    enable("one", "v1");
    enable("two", "v1");
    when(client.embed(any(), anyList(), eq(EmbeddingTaskType.RETRIEVAL_DOCUMENT), any()))
        .thenReturn(batch);
    when(mapper.cosine(anyString(), anyString())).thenReturn(List.of(0.85));
    assertThat(ranking.similarities("one", "a", docs)).containsEntry("a", 0.85);
    ranking.similarities("one", "b", docs);
    verify(client).embed(any(), anyList(), any(), any());
    ranking.similarities("two", "c", docs);
    enable("one", "v2");
    ranking.similarities("one", "d", docs);
    ranking.similarities("one", "e", Map.of("a", "版本"));
    verify(client, times(4)).embed(any(), anyList(), any(), any());
  }

  @Test
  void unavailableEmbeddingAndStorageFallBackWithoutCachingFailedCatalogs() {
    assertThat(ranking.similarities("one", "q", docs)).isEmpty();
    verifyNoInteractions(client, mapper);
    enable("one", "v1");
    when(client.embed(any(), anyList(), any(), any()))
        .thenThrow(new EmbeddingCallException("timeout"))
        .thenReturn(batch);
    when(mapper.cosine(any(), any()))
        .thenThrow(new org.springframework.dao.DataAccessResourceFailureException("offline"))
        .thenReturn(List.of(Double.NaN))
        .thenReturn(List.of(1.0));
    for (int i = 0; i < 3; i++) {
      assertThat(ranking.similarities("one", "q", docs)).isEmpty();
    }
    assertThat(ranking.similarities("one", "q", docs)).containsEntry("a", 1.0);
  }
}
