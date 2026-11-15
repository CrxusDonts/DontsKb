package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class ArtifactV2ToolsTest {
  @Test
  void prepareReturnsReferenceAndMermaidNodeSemantics() {
    var legacy = mock(ArtifactTools.class);
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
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
    var image =
        ImageBlock.builder()
            .source(new Base64Source("image/png", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"))
            .build();
    Toolkit toolkit = new Toolkit();
    var definition =
        ToolBase.builder()
            .name("prepare_document_artifact")
            .description("legacy")
            .inputSchema(Map.of("type", "object", "properties", Map.of()));
    toolkit.registerTool(
        new ToolBase(definition) {
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.just(
                ToolResultBlock.of(
                    List.of(
                        TextBlock.builder()
                            .text(
                                "{\"artifactId\":\"id\",\"artifactVersion\":1,\"sourceHash\":\"hash\",\"kind\":\"mermaid\",\"status\":\"ready\"}")
                            .build(),
                        image)));
          }
        });
    stubExecutionTools(legacy, toolkit);
    var tools =
        new ArtifactToolsV2(
            legacy,
            refs,
            artifacts,
            Schedulers.immediate(),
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
    assertThat(result.getOutput().toString())
        .contains("artifactRef", "opaque", "codeBlock", "mermaid");
    assertThat(result.getOutput()).contains(image);
  }

  @Test
  void repeatedArtifactDiagnosticPersistsNoProgressStop() {
    var legacy = mock(ArtifactTools.class);
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var issue =
        new com.donts.backend.knowledge.api.draft.DraftIssue(
            "bad", "/source", "bad", null, Map.of());
    var current =
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id("id")
            .version(1)
            .inputHash("a".repeat(64))
            .requestHash("b".repeat(64))
            .kind(com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.HTML)
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.INVALID)
            .issues(List.of(issue))
            .build();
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
        .thenReturn(
            current.toBuilder()
                .state(
                    com.donts.backend.agent.application.content.artifact.dto.ArtifactState.STOPPED)
                .build());
    Toolkit toolkit = new Toolkit();
    var definition =
        ToolBase.builder()
            .name("prepare_document_artifact")
            .description("legacy")
            .inputSchema(Map.of("type", "object", "properties", Map.of()));
    toolkit.registerTool(
        new ToolBase(definition) {
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.just(
                ToolResultBlock.text(
                    "{\"artifactId\":\"id\",\"artifactVersion\":1,\"kind\":\"html\",\"status\":\"needs_correction\"}"));
          }
        });
    stubExecutionTools(legacy, toolkit);
    var tools =
        new ArtifactToolsV2(
            legacy,
            refs,
            artifacts,
            Schedulers.immediate(),
            progress,
            ModelToolCallFixtures.memory());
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
    var legacy = mock(ArtifactTools.class);
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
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
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id("id")
            .version(1)
            .kind(com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.HTML)
            .sourceHash("old-hash")
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.READY)
            .build();
    var current = first.toBuilder().version(2).sourceHash("new-hash").build();
    when(refs.resolve(lease, "old-ref", "artifact")).thenReturn(old);
    when(refs.issue(lease, "artifact", "id", 2, "new-hash")).thenReturn(next);
    when(artifacts.inspect(lease, "id")).thenReturn(first, current, current, current);
    when(artifacts.recordedV2(lease, "same-call"))
        .thenReturn(Optional.empty(), Optional.of(current));
    Toolkit toolkit = new Toolkit();
    var definition =
        ToolBase.builder()
            .name("prepare_document_artifact")
            .description("legacy")
            .inputSchema(Map.of("type", "object", "properties", Map.of()));
    toolkit.registerTool(
        new ToolBase(definition) {
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.just(
                ToolResultBlock.text(
                    "{\"artifactId\":\"id\",\"artifactVersion\":2,\"sourceHash\":\"new-hash\",\"kind\":\"html\",\"status\":\"ready\"}"));
          }
        });
    stubExecutionTools(legacy, toolkit);
    var tools =
        new ArtifactToolsV2(
            legacy,
            refs,
            artifacts,
            Schedulers.immediate(),
            progress,
            ModelToolCallFixtures.memory());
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
    var legacy = mock(ArtifactTools.class);
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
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
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id("id")
            .version(1)
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.ABANDONED)
            .build();
    when(artifacts.discard(lease, "discard", ref, "cannot use")).thenReturn(abandoned);
    stubExecutionTools(legacy, new Toolkit());
    var tools =
        new ArtifactToolsV2(
            legacy,
            refs,
            artifacts,
            Schedulers.immediate(),
            progress,
            ModelToolCallFixtures.memory());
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

  private static void stubExecutionTools(ArtifactTools tools, Toolkit delegates) {
    when(tools.executionTool(any(), any(), anySet(), any()))
        .thenAnswer(
            invocation -> {
              var tool =
                  (com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTool)
                      invocation.getArgument(3);
              var found = delegates.getTool(tool.getCode());
              return found != null
                  ? found
                  : new SchemaOnlyTool(tool.getCode(), "test", Map.of("type", "object"));
            });
  }
}
