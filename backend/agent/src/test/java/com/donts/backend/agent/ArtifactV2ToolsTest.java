package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactCommand;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactPage;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactState;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.artifact.dto.RenderedPage;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.content.source.NativeArtifactSources;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

class ArtifactV2ToolsTest {
  @Test
  void prepareReturnsReferenceAndMermaidNodeSemantics() {
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var visuals = mock(ArtifactVisuals.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        ModelReference.builder()
            .ref("opaque")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("hash")
            .build();
    when(refs.issue(lease, "artifact", "id", 1, "hash")).thenReturn(ref);
    var ready =
        DocumentArtifact.builder()
            .id("id")
            .version(1)
            .kind(ArtifactKind.MERMAID)
            .sourceHash("hash")
            .state(ArtifactState.READY)
            .pages(List.of(new ArtifactPage("Mermaid", "png", 1, 1)))
            .build();
    when(artifacts.prepare(eq(lease), eq("call"), any())).thenReturn(ready);
    var image =
        ImageBlock.builder()
            .source(new Base64Source("image/png", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"))
            .build();
    when(visuals.images(eq(lease), any(), eq(1))).thenReturn(List.of(image));
    var tools = artifactTools(artifacts, visuals, refs, mock(CorrectionProgress.class));
    var input = Map.<String, Object>of("kind", "mermaid", "source", "graph TD; A-->B");
    var use =
        ToolUseBlock.builder().id("call").name("prepare_document_artifact").input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true, Set.of("mermaid"))
            .getTool("prepare_document_artifact")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(result.getOutput().toString())
        .contains("artifactRef", "opaque", "codeBlock", "mermaid");
    assertThat(result.getOutput()).contains(image);
  }

  @Test
  void repeatedArtifactDiagnosticPersistsNoProgressStop() {
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var progress = mock(CorrectionProgress.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var issue = new DraftIssue("bad", "/source", "bad", null, Map.of());
    var current =
        DocumentArtifact.builder()
            .id("id")
            .version(1)
            .inputHash("a".repeat(64))
            .requestHash("b".repeat(64))
            .kind(ArtifactKind.HTML)
            .state(ArtifactState.INVALID)
            .issues(List.of(issue))
            .build();
    when(artifacts.prepare(eq(lease), eq("call"), any())).thenReturn(current);
    when(artifacts.inspect(lease, "id")).thenReturn(current);
    var ref =
        ModelReference.builder()
            .ref("opaque")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("a".repeat(64))
            .build();
    when(refs.issue(lease, "artifact", "id", 1, "a".repeat(64))).thenReturn(ref);
    when(progress.observe(
            eq(lease), eq("artifact"), eq("id"), eq("b".repeat(64)), anyString(), eq("call")))
        .thenReturn(true);
    when(artifacts.stopAfterNoProgress(lease, "id", 1))
        .thenReturn(current.toBuilder().state(ArtifactState.STOPPED).build());
    var tools = artifactTools(artifacts, mock(ArtifactVisuals.class), refs, progress);
    var input = Map.<String, Object>of("kind", "html", "source", "invalid");
    var use =
        ToolUseBlock.builder().id("call").name("prepare_document_artifact").input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true, Set.of("html"))
            .getTool("prepare_document_artifact")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("repair_stopped", "no_progress");
    verify(artifacts).stopAfterNoProgress(lease, "id", 1);
  }

  @Test
  void completedRevisionReplaysAfterArtifactAdvancesButNewCallsRejectOldRef() {
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var progress = mock(CorrectionProgress.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var old =
        ModelReference.builder()
            .ref("old-ref")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("old-hash")
            .build();
    var next =
        ModelReference.builder()
            .ref("new-ref")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(2)
            .digest("new-hash")
            .build();
    var first =
        DocumentArtifact.builder()
            .id("id")
            .version(1)
            .kind(ArtifactKind.HTML)
            .sourceHash("old-hash")
            .state(ArtifactState.READY)
            .build();
    var current = first.toBuilder().version(2).sourceHash("new-hash").build();
    when(refs.resolve(lease, "old-ref", "artifact")).thenReturn(old);
    when(refs.issue(lease, "artifact", "id", 2, "new-hash")).thenReturn(next);
    when(artifacts.inspect(lease, "id")).thenReturn(first, current, current, current);
    when(artifacts.recorded(lease, "same-call")).thenReturn(Optional.empty(), Optional.of(current));
    when(artifacts.prepare(eq(lease), eq("same-call"), any())).thenReturn(current);
    var tools = artifactTools(artifacts, mock(ArtifactVisuals.class), refs, progress);
    var v2tool =
        tools.toolkit(lease, () -> true, Set.of("html")).getTool("revise_document_artifact");
    var input = Map.<String, Object>of("artifactRef", "old-ref", "source", "fixed");
    var firstCall =
        ToolUseBlock.builder()
            .id("same-call")
            .name("revise_document_artifact")
            .input(input)
            .build();
    var firstResult =
        v2tool
            .callAsync(ToolCallParam.builder().toolUseBlock(firstCall).input(input).build())
            .block();
    var replay =
        v2tool
            .callAsync(ToolCallParam.builder().toolUseBlock(firstCall).input(input).build())
            .block();
    assertThat(replay.getOutput().toString()).isEqualTo(firstResult.getOutput().toString());
    var changed = Map.<String, Object>of("artifactRef", "old-ref", "source", "different");
    assertThat(
            v2tool
                .callAsync(ToolCallParam.builder().toolUseBlock(firstCall).input(changed).build())
                .block()
                .getOutput()
                .toString())
        .contains("call_conflict");
    var otherCall =
        ToolUseBlock.builder().id("new-call").name("revise_document_artifact").input(input).build();
    var stale =
        v2tool
            .callAsync(ToolCallParam.builder().toolUseBlock(otherCall).input(input).build())
            .block();
    assertThat(stale.getOutput().toString()).contains("stale_reference");
  }

  @Test
  void discardToolUsesExactArtifactReference() {
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var progress = mock(CorrectionProgress.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        ModelReference.builder()
            .ref("opaque")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("hash")
            .build();
    when(refs.resolve(lease, "opaque", "artifact")).thenReturn(ref);
    var abandoned =
        DocumentArtifact.builder().id("id").version(1).state(ArtifactState.ABANDONED).build();
    when(artifacts.discard(lease, "discard", ref, "cannot use")).thenReturn(abandoned);
    var tools = artifactTools(artifacts, mock(ArtifactVisuals.class), refs, progress);
    var input = Map.<String, Object>of("artifactRef", "opaque", "reason", "cannot use");
    var use =
        ToolUseBlock.builder().id("discard").name("discard_document_artifact").input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true, Set.of("html"))
            .getTool("discard_document_artifact")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("abandoned");
    verify(artifacts).discard(lease, "discard", ref, "cannot use");
  }

  @ParameterizedTest
  @CsvSource({
    "html,<html><body>A1 / A2 / A3</body></html>,<html><body>A2 / B2 / </body></html>",
    "mermaid,graph TD; A1-->A2; A3; B2-->D,graph TD; A2-->B2; ; B2-->D"
  })
  void preparesPatchedFrozenSourceWithNoCascade(String kind, String before, String expected) {
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .runId("run")
            .fencing(1)
            .build();
    var store = mock(TaskMaterialStore.class);
    var refs = mock(ModelReferences.class);
    var records = mock(DocumentArtifactStore.class);
    var renderer = mock(ArtifactRenderer.class);
    var uploads = mock(AssetUploadApi.class);
    when(uploads.uploadOnce(any(), any(), any(), any(), any()))
        .thenAnswer(
            call ->
                AssetApi.AssetView.builder()
                    .id(UUID.randomUUID().toString())
                    .fileName(call.getArgument(2))
                    .contentType(call.getArgument(3))
                    .size((long) ((byte[]) call.getArgument(4)).length)
                    .build());
    when(renderer.render(eq(lease), eq(ArtifactKind.MERMAID), any()))
        .thenReturn(List.of(new RenderedPage("图", new byte[] {1}, 1, 1)));
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    var artifacts =
        new DocumentArtifacts(
            records,
            fence,
            new NativeArtifactSources(),
            renderer,
            ArtifactFixtures.uploads(uploads),
            mock(DocumentCandidateStore.class));
    String hash = DocumentArtifacts.hash(expected);
    when(refs.issue(eq(lease), eq("artifact"), anyString(), eq(1), eq(hash)))
        .thenAnswer(
            call ->
                ModelReference.builder()
                    .ownerId(lease.ownerId())
                    .taskId(lease.taskId())
                    .goalRevision(lease.goalRevision())
                    .kind("artifact")
                    .ref("patched")
                    .objectId(call.getArgument(2))
                    .version(1)
                    .digest(hash)
                    .build());
    freeze(store, kind, before);
    var tool =
        artifactTools(
                artifacts,
                mock(ArtifactVisuals.class),
                refs,
                mock(CorrectionProgress.class),
                mock(BlockSources.class),
                store)
            .toolkit(lease, () -> true, Set.of(kind))
            .getTool("prepare_document_artifact");

    var invalid =
        Map.<String, Object>of(
            "kind",
            kind,
            "sourceMaterialId",
            "frozen",
            "edits",
            List.of(
                Map.of("oldText", "A1", "newText", "changed"),
                Map.of("oldText", "absent", "newText", "unreachable")));
    assertThat(invoke(tool, "failed", invalid)).contains("source_edit_no_match");
    verifyNoInteractions(records, uploads);

    var input =
        Map.<String, Object>of(
            "kind",
            kind,
            "sourceMaterialId",
            "frozen",
            "edits",
            List.of(
                Map.of("oldText", "A2", "newText", "B2"),
                Map.of("oldText", "A1", "newText", "A2"),
                Map.of("oldText", "A3", "newText", "")));
    assertThat(invoke(tool, "patch", input)).contains("patched");
    var bytes = org.mockito.ArgumentCaptor.forClass(byte[].class);
    verify(uploads)
        .uploadOnce(eq("owner"), anyString(), startsWith("作品."), anyString(), bytes.capture());
    assertThat(bytes.getValue()).isEqualTo(expected.getBytes(StandardCharsets.UTF_8));
    var snapshots = org.mockito.ArgumentCaptor.forClass(DocumentArtifact.class);
    verify(records, times(3)).save(snapshots.capture());
    DocumentArtifact ready = snapshots.getAllValues().getLast();
    assertThat(ready.state()).isEqualTo(ArtifactState.READY);
    assertThat(ready.sourceHash()).isEqualTo(hash);
    assertThat(ready.sourceOrigin().blockId()).isEqualTo("block");
    if (kind.equals("html")) {
      assertThat(ready.node().get("attrs"))
          .isInstanceOfSatisfying(
              Map.class, attrs -> assertThat(attrs.get("externalResources")).isEqualTo(true));
    }
  }

  @Test
  void validatesTheWholePatchBeforePreparingAnArtifact() {
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var store = mock(TaskMaterialStore.class);
    var artifacts = mock(DocumentArtifacts.class);
    String longSource = "graph TD; " + "x".repeat(49980) + "1234567890";
    freeze(store, "mermaid", longSource);
    var tool =
        artifactTools(
                artifacts,
                mock(ArtifactVisuals.class),
                mock(ModelReferences.class),
                mock(CorrectionProgress.class),
                mock(BlockSources.class),
                store)
            .toolkit(lease, () -> true, Set.of("html", "mermaid"))
            .getTool("prepare_document_artifact");
    assertThat(
            invoke(
                tool,
                "over-budget",
                patch(
                    "mermaid",
                    List.of(Map.of("oldText", "1234567890", "newText", "x".repeat(11))))))
        .contains("SOURCE_BUDGET_EXCEEDED");
    freeze(store, "mermaid", "graph TD; ABC-->XYZ; XYZ");

    assertThat(
            invoke(
                tool,
                "ambiguous",
                patch("mermaid", List.of(Map.of("oldText", "XYZ", "newText", "new")))))
        .contains("source_edit_ambiguous");
    assertThat(
            invoke(
                tool,
                "duplicate",
                patch(
                    "mermaid",
                    List.of(
                        Map.of("oldText", "ABC", "newText", "first"),
                        Map.of("oldText", "ABC", "newText", "second")))))
        .contains("source_edit_duplicate");
    assertThat(
            invoke(
                tool,
                "overlap",
                patch(
                    "mermaid",
                    List.of(
                        Map.of("oldText", "ABC", "newText", "first"),
                        Map.of("oldText", "BC-->X", "newText", "second")))))
        .contains("source_edit_overlap");
    assertThat(invoke(tool, "malformed", patch("mermaid", List.of(Map.of("oldText", "ABC")))))
        .contains("/edits/0");
    assertThat(
            invoke(
                tool,
                "ineligible",
                patch("html", List.of(Map.of("oldText", "ABC", "newText", "new")))))
        .contains("/sourceMaterialId");
    assertThat(
            invoke(
                tool,
                "no-net-change",
                patch(
                    "mermaid",
                    List.of(
                        Map.of("oldText", "A", "newText", "ABC"),
                        Map.of("oldText", "BC", "newText", "")))))
        .contains("no_change");
    verifyNoInteractions(artifacts);
  }

  @Test
  void patchRevisionReplaysAgainstTheOriginalVersionAndRejectsStaleOrChangedCalls() {
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var sources = mock(BlockSources.class);
    String original = "<html><body>old</body></html>";
    String revised = "<html><body>new</body></html>";
    var first =
        DocumentArtifact.builder()
            .id("id")
            .version(1)
            .kind(ArtifactKind.HTML)
            .sourceAssetId("asset1")
            .sourceHash(DocumentArtifacts.hash(original))
            .state(ArtifactState.READY)
            .build();
    var second =
        first.toBuilder()
            .version(2)
            .sourceAssetId("asset2")
            .sourceHash(DocumentArtifacts.hash(revised))
            .build();
    var oldRef =
        ModelReference.builder()
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest(first.sourceHash())
            .ref("old-ref")
            .build();
    var newRef = oldRef.toBuilder().version(2).digest(second.sourceHash()).ref("new-ref").build();
    when(refs.resolve(lease, "old-ref", "artifact")).thenReturn(oldRef);
    when(refs.issue(lease, "artifact", "id", 2, second.sourceHash())).thenReturn(newRef);
    when(artifacts.inspect(lease, "id")).thenReturn(first, second, second);
    when(artifacts.recorded(lease, "patch")).thenReturn(Optional.empty(), Optional.of(second));
    when(artifacts.inspectVersion(lease, "id", 1)).thenReturn(first);
    when(sources.artifactText(lease, first)).thenReturn(original);
    when(artifacts.prepare(eq(lease), eq("patch"), any())).thenReturn(second);
    var tool =
        artifactTools(
                artifacts,
                mock(ArtifactVisuals.class),
                refs,
                mock(CorrectionProgress.class),
                sources,
                mock(TaskMaterialStore.class))
            .toolkit(lease, () -> true, Set.of("html"))
            .getTool("revise_document_artifact");
    var input =
        Map.<String, Object>of(
            "artifactRef", "old-ref", "edits", List.of(Map.of("oldText", "old", "newText", "new")));
    String result = invoke(tool, "patch", input);
    assertThat(result).contains("new-ref");
    assertThat(invoke(tool, "patch", input)).isEqualTo(result);
    assertThat(invoke(tool, "stale", input)).contains("stale_reference");
    var changed =
        Map.<String, Object>of(
            "artifactRef",
            "old-ref",
            "edits",
            List.of(Map.of("oldText", "old", "newText", "changed")));
    assertThat(invoke(tool, "patch", changed)).contains("call_conflict");
    var command = org.mockito.ArgumentCaptor.forClass(ArtifactCommand.class);
    verify(artifacts, times(2)).prepare(eq(lease), eq("patch"), command.capture());
    assertThat(command.getAllValues())
        .allSatisfy(
            value -> {
              assertThat(value.source()).isEqualTo(revised);
              assertThat(value.expectedVersion()).isEqualTo(1);
            });
    verify(sources, never()).artifactText(lease, second);
  }

  private static Map<String, Object> patch(String kind, List<?> edits) {
    return Map.of("kind", kind, "sourceMaterialId", "frozen", "edits", edits);
  }

  private static void freeze(TaskMaterialStore store, String kind, String source) {
    var metadata =
        MaterialView.builder()
            .id("frozen")
            .revision(1)
            .externalSource(
                "document-block:doc:block:1:"
                    + kind
                    + ":"
                    + "a".repeat(64)
                    + ":"
                    + kind.equals("html"))
            .sha256(DocumentArtifacts.hash(source))
            .byteSize(source.length())
            .characters(source.length())
            .card(MaterialCards.documentBlock("文档", 1, source))
            .build();
    when(store.readMaterial("owner", "task", "frozen"))
        .thenReturn(new MaterialContent(metadata, source, null));
  }

  private static String invoke(AgentTool tool, String call, Map<String, Object> input) {
    var use = ToolUseBlock.builder().id(call).name(tool.getName()).input(input).build();
    return tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
        .block()
        .getOutput()
        .toString();
  }

  private static ArtifactTools artifactTools(
      DocumentArtifacts artifacts,
      ArtifactVisuals visuals,
      ModelReferences refs,
      CorrectionProgress progress) {
    return artifactTools(
        artifacts,
        visuals,
        refs,
        progress,
        mock(BlockSources.class),
        mock(TaskMaterialStore.class));
  }

  @SuppressWarnings("unchecked")
  private static ArtifactTools artifactTools(
      DocumentArtifacts artifacts,
      ArtifactVisuals visuals,
      ModelReferences refs,
      CorrectionProgress progress,
      BlockSources sources,
      TaskMaterialStore store) {
    TaskFence tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    return new ArtifactTools(
        new BlockSourceTool(sources, tasks, Schedulers.immediate()),
        artifacts,
        sources,
        new MaterialContentReader((ObjectProvider<AssetApi>) mock(ObjectProvider.class), null),
        tasks,
        store,
        Schedulers.immediate(),
        visuals,
        refs,
        progress,
        ModelToolCallFixtures.memory());
  }
}
