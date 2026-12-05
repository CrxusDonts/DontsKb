package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.domain.content.model.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class BlockSourceTest {
  @Test
  void pagedSourceIsBoundToActualRevisionBlockAndHash() {
    var knowledge = mock(KnowledgeApi.class);
    var assets = mock(AssetApi.class);
    String source = "graph TD; A-->B\n".repeat(1000);
    DocumentContent content =
        JsonUtils.fromJson(
            JsonUtils.toJson(
                Map.of(
                    "schemaVersion",
                    4,
                    "editor",
                    Map.of(
                        "type",
                        "doc",
                        "content",
                        List.of(
                            Map.of(
                                "type",
                                "codeBlock",
                                "attrs",
                                Map.of("blockId", "source", "language", "mermaid"),
                                "content",
                                List.of(Map.of("type", "text", "text", source))))))),
            DocumentContent.class);
    when(knowledge.readSnapshot("owner", "document"))
        .thenReturn(
            new KnowledgeApi.DocumentSnapshot(
                "document", "title", content, 7, java.time.Instant.now(), List.of()));
    var tasks = mock(com.donts.backend.agent.application.material.port.TaskMaterialStore.class);
    when(tasks.saveMaterial(any(), any())).thenAnswer(a -> a.getArgument(1));
    var reader =
        new BlockSources(
            knowledge, providerOf(assets), tasks, providerOf(mock(AssetUploadApi.class)));
    var lease = RunLease.builder().ownerId("owner").build();
    var first = reader.read(lease, "document", "source", 7, null);
    assertThat(first.get("sourceMaterialId")).isNotNull();
    assertThat(first).containsEntry("editableArtifactKind", "mermaid");
    verify(tasks).saveMaterial(any(), any());
    assertThat(first.get("complete")).isEqualTo(false);
    assertThat(first.get("source").toString()).hasSize(12000);
    assertThat(first.get("cursor")).isNotNull();
    var last = reader.read(lease, "document", "source", 7, (String) first.get("cursor"));
    assertThat(last.get("complete")).isEqualTo(true);
    assertThatThrownBy(
            () -> reader.read(lease, "document", "source", 8, (String) first.get("cursor")))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verifyNoInteractions(assets);
  }

  @SuppressWarnings("unchecked")
  private static <T> org.springframework.beans.factory.ObjectProvider<T> providerOf(T instance) {
    org.springframework.beans.factory.ObjectProvider<T> provider =
        mock(org.springframework.beans.factory.ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }
}
