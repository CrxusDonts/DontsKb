package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.*;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ArtifactVisionTest {
  final TaskStore tasks = mock(TaskStore.class);
  final DocumentArtifacts artifacts = mock(DocumentArtifacts.class);
  final AssetApi assets = mock(AssetApi.class);
  final ExecutionLease lease =
      ExecutionLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
  final byte[] png =
      Base64.getDecoder()
          .decode(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jw1sAAAAASUVORK5CYII=");

  ArtifactVisionTest() {
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    when(artifacts.prepare(any(), any(), any())).thenReturn(artifact());
    when(artifacts.inspect(any(), eq("art"))).thenReturn(artifact());
    var metadata =
        AssetApi.AssetView.builder().id("png").contentType("image/png").size(png.length).build();
    when(assets.get("owner", "png")).thenReturn(metadata);
    when(assets.read("owner", "png")).thenReturn(new AssetApi.AssetDownload(metadata, png));
  }

  DocumentArtifact artifact() {
    return DocumentArtifact.builder()
        .id("art")
        .ownerId("owner")
        .taskId("task")
        .version(1)
        .kind(ArtifactKind.MERMAID)
        .state(ArtifactState.READY)
        .sourceAssetId("src")
        .pages(List.of(new ArtifactPage("Mermaid", "png", 1, 1)))
        .build();
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    var tools =
        new ArtifactTools(
            artifacts,
            mock(BlockSources.class),
            mock(MaterialContentReader.class),
            tasks,
            Schedulers.immediate(),
            new ArtifactVisuals(ArtifactFixtures.assets(assets), tasks));
    var use = ToolUseBlock.builder().id("call").name(name).input(input).build();
    return tools
        .toolkit(lease, () -> true)
        .getTool(name)
        .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
        .block();
  }

  @Test
  void preparedDiagramIncludesActualPrivatePngForModelVisualReview() {
    var result =
        call("prepare_document_artifact", Map.of("kind", "mermaid", "source", "graph TD; A-->B"));
    assertThat(result.getOutput()).filteredOn(ImageBlock.class::isInstance).hasSize(1);
    var image =
        (ImageBlock)
            result.getOutput().stream()
                .filter(ImageBlock.class::isInstance)
                .findFirst()
                .orElseThrow();
    assertThat(((Base64Source) image.getSource()).getData())
        .isEqualTo(Base64.getEncoder().encodeToString(png));
    assertThat(((TextBlock) result.getOutput().getFirst()).getText()).contains("art");
  }

  @Test
  void explicitPreviewReadsOwnedBytesButSummaryDoesNotLoadImages() {
    assertThat(
            call("inspect_document_artifact", Map.of("artifactId", "art", "view", "summary"))
                .getOutput())
        .hasSize(1);
    verifyNoInteractions(assets);
    var result = call("inspect_document_artifact", Map.of("artifactId", "art", "view", "preview"));
    assertThat(result.getOutput()).filteredOn(ImageBlock.class::isInstance).hasSize(1);
    verify(assets).read("owner", "png");
  }

  @Test
  void oversizedOrNonPngAttachmentsAreNotReadOrPresentedAsVisualSuccess() {
    for (var metadata :
        List.of(
            AssetApi.AssetView.builder().id("png").contentType("text/html").size(10).build(),
            AssetApi.AssetView.builder()
                .id("png")
                .contentType("image/png")
                .size(9 * 1024 * 1024)
                .build())) {
      when(assets.get("owner", "png")).thenReturn(metadata);
      var result =
          call("inspect_document_artifact", Map.of("artifactId", "art", "view", "preview"));
      assertThat(result.getState()).isEqualTo(ToolResultState.ERROR);
      assertThat(result.getOutput()).noneMatch(ImageBlock.class::isInstance);
    }
    verify(assets, never()).read(any(), any());
  }

  @Test
  void assetPermissionAndLeaseFailuresRemainFailuresInsteadOfAnEmptyPreview() {
    when(assets.get("owner", "png")).thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED));
    assertThatThrownBy(
            () -> call("inspect_document_artifact", Map.of("artifactId", "art", "view", "preview")))
        .isInstanceOf(BusinessException.class);
    verify(assets, never()).read(any(), any());
  }
}
