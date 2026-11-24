package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactPage;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactState;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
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

  private static ArtifactTools artifactTools(
      DocumentArtifacts artifacts,
      ArtifactVisuals visuals,
      ModelReferences refs,
      CorrectionProgress progress) {
    TaskFence tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    BlockSources sources = mock(BlockSources.class);
    return new ArtifactTools(
        new BlockSourceTool(sources, tasks, Schedulers.immediate()),
        artifacts,
        sources,
        mock(MaterialContentReader.class),
        tasks,
        mock(TaskMaterialStore.class),
        Schedulers.immediate(),
        visuals,
        refs,
        progress,
        ModelToolCallFixtures.memory());
  }
}
