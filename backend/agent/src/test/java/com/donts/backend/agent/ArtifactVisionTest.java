package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.*;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ArtifactVisionTest {
  final TaskFence tasks = mock(TaskFence.class);
  final DocumentArtifacts artifacts = mock(DocumentArtifacts.class);
  final AssetApi assets = mock(AssetApi.class);
  final RunLease lease =
      RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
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
        .sourceHash("source-hash")
        .state(ArtifactState.READY)
        .sourceAssetId("src")
        .pages(List.of(new ArtifactPage("Mermaid", "png", 1, 1)))
        .build();
  }

  final com.donts.backend.agent.application.content.ModelReferences refs = references(tasks);

  String artifactRef() {
    return refs.issue(lease, "artifact", "art", 1, "source-hash").ref();
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    var sources = mock(BlockSources.class);
    var tools =
        new ArtifactTools(
            new BlockSourceTool(sources, tasks, Schedulers.immediate()),
            artifacts,
            sources,
            mock(MaterialContentReader.class),
            tasks,
            mock(TaskMaterialStore.class),
            Schedulers.immediate(),
            new ArtifactVisuals(ArtifactFixtures.assets(assets), tasks, null),
            refs,
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var use = ToolUseBlock.builder().id("call").name(name).input(input).build();
    return tools
        .toolkit(lease, () -> true, Set.of("html", "mermaid", "drawio"))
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
    assertThat(((TextBlock) result.getOutput().getFirst()).getText())
        .contains("artifactRef")
        .doesNotContain("artifactId");
  }

  @Test
  void v2PreparePreservesOwnedPngAndReportsMermaidNativeSemantics() {
    var ready = artifact().toBuilder().sourceHash("source-hash").build();
    when(artifacts.prepare(any(), any(), any())).thenReturn(ready);
    var refs = mock(com.donts.backend.agent.application.content.ModelReferences.class);
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("art")
            .version(1)
            .digest("source-hash")
            .build();
    when(refs.issue(lease, "artifact", "art", 1, "source-hash")).thenReturn(ref);
    var sources = mock(BlockSources.class);
    var tools =
        new ArtifactTools(
            new BlockSourceTool(sources, tasks, Schedulers.immediate()),
            artifacts,
            sources,
            mock(MaterialContentReader.class),
            tasks,
            mock(TaskMaterialStore.class),
            Schedulers.immediate(),
            new ArtifactVisuals(ArtifactFixtures.assets(assets), tasks, null),
            refs,
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("kind", "mermaid", "source", "graph TD; A-->B");
    var use =
        ToolUseBlock.builder().id("call").name("prepare_document_artifact").input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true, Set.of("mermaid"))
            .getTool("prepare_document_artifact")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    var image =
        (ImageBlock)
            result.getOutput().stream()
                .filter(ImageBlock.class::isInstance)
                .findFirst()
                .orElseThrow();
    assertThat(((Base64Source) image.getSource()).getData())
        .isEqualTo(Base64.getEncoder().encodeToString(png));
    assertThat(((TextBlock) result.getOutput().getFirst()).getText())
        .contains("opaque", "codeBlock", "mermaid", "previewable");
  }

  @Test
  void explicitPreviewReadsOwnedBytesButSummaryDoesNotLoadImages() {
    assertThat(
            call(
                    "inspect_document_artifact",
                    Map.of("artifactRef", artifactRef(), "view", "summary"))
                .getOutput())
        .hasSize(1);
    verifyNoInteractions(assets);
    var result =
        call("inspect_document_artifact", Map.of("artifactRef", artifactRef(), "view", "preview"));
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
          call(
              "inspect_document_artifact", Map.of("artifactRef", artifactRef(), "view", "preview"));
      assertThat(result.getState()).isEqualTo(ToolResultState.ERROR);
      assertThat(result.getOutput()).noneMatch(ImageBlock.class::isInstance);
    }
    verify(assets, never()).read(any(), any());
  }

  @Test
  void assetPermissionAndLeaseFailuresRemainFailuresInsteadOfAnEmptyPreview() {
    when(assets.get("owner", "png")).thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED));
    assertThatThrownBy(
            () ->
                call(
                    "inspect_document_artifact",
                    Map.of("artifactRef", artifactRef(), "view", "preview")))
        .isInstanceOf(BusinessException.class);
    verify(assets, never()).read(any(), any());
  }

  @Test
  void nonVisionModelOmitsImageBlocksInsteadOfCrashingNextModelTurn() {
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.supportsVision(lease)).thenReturn(false);
    @SuppressWarnings("unchecked")
    org.springframework.beans.factory.ObjectProvider<
            com.donts.backend.agent.application.model.TaskModelSelections>
        provider = mock(org.springframework.beans.factory.ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(selections);
    var visuals = new ArtifactVisuals(ArtifactFixtures.assets(assets), tasks, provider);
    var blocks = visuals.images(lease, ArtifactReport.of(artifact()), 1);
    assertThat(blocks).hasSize(1);
    assertThat(blocks).noneMatch(ImageBlock.class::isInstance);
    assertThat(((TextBlock) blocks.getFirst()).getText()).contains("未声明支持图片输入");
    verify(assets, never()).read(any(), any());
  }

  private static com.donts.backend.agent.application.content.ModelReferences references(
      TaskFence tasks) {
    var rows =
        new java.util.HashMap<
            String, com.donts.backend.agent.application.content.dto.ModelReference>();
    var store =
        new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
          public com.donts.backend.agent.application.content.dto.ModelReference insert(
              com.donts.backend.agent.application.content.dto.ModelReference value) {
            rows.put(value.ref(), value);
            return value;
          }

          public java.util.Optional<com.donts.backend.agent.application.content.dto.ModelReference>
              find(String ref) {
            return java.util.Optional.ofNullable(rows.get(ref));
          }
        };
    return new com.donts.backend.agent.application.content.ModelReferences(store, tasks);
  }
}
