package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.*;
import java.util.Map;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class CandidateV2ToolsTest {
  @Test
  void firstPrepareRejectsInventedIdentity() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var toolkit = tools.toolkit(lease, () -> true);
    var approvalSchema =
        toolkit.getToolSchemas().stream()
            .filter(schema -> schema.getName().equals("apply_document_candidate"))
            .findFirst()
            .orElseThrow();
    assertThat(toolkit.getToolNames()).doesNotContain("request_document_approval");
    assertThat(approvalSchema.getDescription()).contains("status=applied", "正式回执");
    var input =
        Map.<String, Object>of(
            "title", "x", "format", "markdown", "body", "text", "candidateId", "invented");
    var use =
        ToolUseBlock.builder().id("call").name("prepare_document_create").input(input).build();
    var result =
        toolkit
            .getTool("prepare_document_create")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("unexpected_field", "/candidateId");
    verify(candidates, never()).prepareV2(any(), any(), any());
    verifyNoInteractions(references);
  }

  @Test
  void createAndReviseRejectWrongBodyShapesBeforePreparing() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var toolkit = tools.toolkit(lease, () -> true);
    var cases =
        java.util.List.of(
            Map.of("format", "native", "body", "{\"type\":\"doc\"}", "actual", "string"),
            Map.of("format", "native", "body", java.util.List.of(), "actual", "array"),
            Map.of(
                "format",
                "native",
                "body",
                Map.of("schemaVersion", 4, "editor", Map.of()),
                "actual",
                "object"),
            Map.of("format", "markdown", "body", Map.of("type", "doc"), "actual", "object"));
    for (var item : cases) {
      for (String name :
          java.util.List.of("prepare_document_create", "revise_document_candidate")) {
        var input = new java.util.LinkedHashMap<String, Object>();
        input.put("title", "x");
        input.put("format", item.get("format"));
        input.put("body", item.get("body"));
        if (name.startsWith("revise")) input.put("candidateRef", "ref");
        var use =
            ToolUseBlock.builder()
                .id(java.util.UUID.randomUUID().toString())
                .name(name)
                .input(input)
                .build();
        var result =
            toolkit
                .getTool(name)
                .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
                .block();
        assertThat(result.getOutput().toString())
            .contains(
                "invalid_argument", "/body", "expected", "actual", item.get("actual").toString());
        if (item.get("format").equals("native"))
          assertThat(result.getOutput().toString()).contains("doc", "example");
      }
    }
    verify(candidates, never()).prepareV2(any(), any(), any());
    verify(candidates, never()).revise(any(), any(), any(), any());
  }

  @Test
  void createReturnsExactReferenceAndVerification() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("ready")
            .candidateId("id")
            .candidateVersion(1)
            .digest("digest")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    when(candidates.prepareV2(eq(lease), eq("call"), any())).thenReturn(view);
    when(candidates.verification(lease, "id", 1))
        .thenReturn(
            com.donts.backend.agent.application.content.CandidateVerifications.describe(null));
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("digest")
            .build();
    when(references.issue(eq(lease), eq("candidate"), eq("id"), eq(1), anyString()))
        .thenReturn(ref);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("title", "x", "format", "markdown", "body", "text");
    var use =
        ToolUseBlock.builder().id("call").name("prepare_document_create").input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true)
            .getTool("prepare_document_create")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("opaque", "verification", "complete");
  }

  @Test
  void approvalResolvesReferenceAndFreezesItsExactVersion() {
    var old = mock(CandidateTools.class);
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(2)
            .digest("digest")
            .build();
    when(references.resolve(lease, "opaque", "candidate")).thenReturn(ref);
    var expected =
        new com.donts.backend.agent.application.content.dto.CandidateDecision(null, null);
    when(candidates.request(lease, "ask", "id", 2, "digest")).thenReturn(expected);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var call =
        ToolUseBlock.builder()
            .id("ask")
            .name("apply_document_candidate")
            .input(Map.of("candidateRef", "opaque"))
            .build();
    assertThat(tools.request(lease, call)).isSameAs(expected);
    verify(candidates).request(lease, "ask", "id", 2, "digest");
  }

  @Test
  void reviseToolUsesTheResolvedVersion() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("digest")
            .build();
    when(references.resolve(lease, "opaque", "candidate")).thenReturn(ref);
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("ready")
            .candidateId("id")
            .candidateVersion(2)
            .digest("next")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    when(candidates.revise(eq(lease), eq("revise"), eq(ref), any())).thenReturn(view);
    when(references.issue(eq(lease), eq("candidate"), eq("id"), eq(2), eq("next"))).thenReturn(ref);
    var input =
        Map.<String, Object>of(
            "candidateRef", "opaque", "title", "x", "format", "markdown", "body", "new");
    var call =
        ToolUseBlock.builder().id("revise").name("revise_document_candidate").input(input).build();
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var result =
        tools
            .toolkit(lease, () -> true)
            .getTool("revise_document_candidate")
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("candidateRef");
    verify(candidates).revise(eq(lease), eq("revise"), eq(ref), any());
  }

  @Test
  void createCompilesArtifactReferencesBeforePreparingCandidate() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    var compiler =
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var body =
        Map.of(
            "type",
            "doc",
            "content",
            java.util.List.of(Map.of("type", "artifact", "artifactRef", "opaque")));
    var compiled =
        Map.of(
            "type",
            "doc",
            "content",
            java.util.List.of(Map.of("type", "artifact", "artifactId", "actual")));
    when(compiler.resolve(lease, body)).thenReturn(compiled);
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("needs_correction")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    when(candidates.prepareV2(eq(lease), eq("call"), any())).thenReturn(view);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            compiler,
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("title", "x", "format", "native", "body", body);
    var call =
        ToolUseBlock.builder().id("call").name("prepare_document_create").input(input).build();
    tools
        .toolkit(lease, () -> true)
        .getTool("prepare_document_create")
        .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
        .block();
    var argument =
        org.mockito.ArgumentCaptor.forClass(
            com.donts.backend.agent.application.content.dto.CandidateCommand.class);
    verify(candidates).prepareV2(eq(lease), eq("call"), argument.capture());
    assertThat(argument.getValue().body()).isEqualTo(compiled);
  }

  @Test
  void inspectReadsOnlyTheReferencedCandidateVersion() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var references = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("digest")
            .build();
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("ready")
            .candidateId("id")
            .candidateVersion(1)
            .digest("digest")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    var inspection =
        new com.donts.backend.agent.application.content.dto.CandidateInspection(
            "ready", view, null, null);
    when(references.resolve(lease, "opaque", "candidate")).thenReturn(ref);
    when(candidates.inspect(lease, "id", 1)).thenReturn(inspection);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            references,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("candidateRef", "opaque", "view", "native");
    var call =
        ToolUseBlock.builder()
            .id("inspect")
            .name("inspect_document_candidate")
            .input(input)
            .build();
    var result =
        tools
            .toolkit(lease, () -> true)
            .getTool("inspect_document_candidate")
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("candidateVersion\":1");
    verify(candidates).inspect(lease, "id", 1);
  }

  @Test
  void editPrepareUsesStructuredOperationsAndActualRevision() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var refs = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var compiler =
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ops =
        java.util.List.of(Map.of("type", "delete_blocks", "blockIds", java.util.List.of("block")));
    when(compiler.resolve(lease, ops)).thenReturn(ops);
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("needs_correction")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    when(candidates.prepareV2(eq(lease), eq("edit"), any())).thenReturn(view);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            refs,
            fence,
            Schedulers.immediate(),
            compiler,
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var input =
        Map.<String, Object>of("documentId", "document", "baseRevision", 3, "operations", ops);
    var call = ToolUseBlock.builder().id("edit").name("prepare_document_edit").input(input).build();
    tools
        .toolkit(lease, () -> true)
        .getTool("prepare_document_edit")
        .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
        .block();
    var argument =
        org.mockito.ArgumentCaptor.forClass(
            com.donts.backend.agent.application.content.dto.CandidateCommand.class);
    verify(candidates).prepareV2(eq(lease), eq("edit"), argument.capture());
    assertThat(argument.getValue().baseRevision()).isEqualTo(3);
    assertThat(argument.getValue().operations()).isEqualTo(ops);
  }

  @Test
  void repeatedCompilerDiagnosticReturnsPersistedNoProgressStop() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var refs = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    var compiler =
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("needs_correction")
            .candidateId("id")
            .candidateVersion(1)
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    var digest =
        com.donts.backend.agent.application.content.DocumentCandidates.referenceDigest(view);
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest(digest)
            .build();
    when(candidates.prepareV2(eq(lease), eq("call"), any())).thenReturn(view);
    when(refs.issue(eq(lease), eq("candidate"), eq("id"), eq(1), eq(digest))).thenReturn(ref);
    when(refs.resolve(lease, "opaque", "candidate")).thenReturn(ref);
    var evidence =
        new com.donts.backend.agent.application.content.dto.CorrectionEvidence(
            "a".repeat(64), "b".repeat(64));
    when(candidates.correctionEvidence(lease, "id", 1)).thenReturn(evidence);
    when(progress.observe(
            lease, "document", "id", evidence.sourceHash(), evidence.diagnosticsHash(), "call"))
        .thenReturn(true);
    var stopped = view.toBuilder().status("repair_stopped").build();
    when(candidates.stopAfterNoProgress(lease, "id", 1)).thenReturn(stopped);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            refs,
            fence,
            Schedulers.immediate(),
            compiler,
            progress,
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("title", "x", "format", "markdown", "body", "invalid");
    var call =
        ToolUseBlock.builder().id("call").name("prepare_document_create").input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true)
            .getTool("prepare_document_create")
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("repair_stopped", "no_progress");
    verify(candidates).stopAfterNoProgress(lease, "id", 1);
  }

  @Test
  void operationsSchemaDeclaresRealDiscriminatorsAndCommonFields() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var tools =
        new CandidateToolsV2(
            old,
            mock(DocumentCandidates.class),
            mock(ModelReferences.class),
            mock(TaskFence.class),
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var schema =
        tools
            .toolkit(lease, () -> true)
            .getTool("prepare_document_edit")
            .getParameters()
            .toString();
    assertThat(schema)
        .contains(
            "replace_text",
            "insert_blocks",
            "delete_blocks",
            "replace_artifact",
            "blockId",
            "expectedOccurrences",
            "artifactRef");
  }

  @Test
  void capabilitiesAdvertiseOnlyV2ReferenceNames() {
    var old = mock(CandidateTools.class);
    Toolkit legacy = new Toolkit();
    var definition =
        ToolBase.builder()
            .name("get_document_capabilities")
            .description("legacy")
            .inputSchema(Map.of("type", "object", "properties", Map.of()));
    legacy.registerTool(
        new ToolBase(definition) {
          public reactor.core.publisher.Mono<io.agentscope.core.message.ToolResultBlock> callAsync(
              ToolCallParam call) {
            return reactor.core.publisher.Mono.just(
                io.agentscope.core.message.ToolResultBlock.text(
                    "{\"candidateTools\":[\"prepare_document_create\"],\"artifactPreparation\":{\"reference\":{\"type\":\"artifact\",\"artifactId\":\"READY identity\"}}}"));
          }
        });
    when(old.readToolkit(any(), any())).thenReturn(legacy);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var tools =
        new CandidateToolsV2(
            old,
            mock(DocumentCandidates.class),
            mock(ModelReferences.class),
            mock(TaskFence.class),
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var call =
        ToolUseBlock.builder().id("cap").name("get_document_capabilities").input(Map.of()).build();
    var result =
        tools
            .toolkit(lease, () -> true)
            .getTool("get_document_capabilities")
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(Map.of()).build())
            .block();
    assertThat(result.getOutput().toString())
        .contains("artifactRef", "revise_document_candidate")
        .doesNotContain("artifactId");
  }

  @Test
  void candidateCreateReplaysBeforeResolvingNowStaleArtifactReference() {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var refs = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    var compiler =
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var body =
        Map.of(
            "type",
            "doc",
            "content",
            java.util.List.of(Map.of("type", "artifact", "artifactRef", "old-artifact")));
    var compiled =
        Map.of(
            "type",
            "doc",
            "content",
            java.util.List.of(Map.of("type", "artifact", "artifactId", "real")));
    var issue =
        new com.donts.backend.knowledge.api.draft.DraftIssue(
            "stale_reference", "/artifactRef", "stale", null, Map.of());
    when(compiler.resolve(lease, body))
        .thenReturn(compiled)
        .thenThrow(
            new com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException(
                issue));
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("ready")
            .candidateId("id")
            .candidateVersion(1)
            .digest("digest")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    when(candidates.prepareV2(eq(lease), eq("same-call"), any())).thenReturn(view);
    when(candidates.recordedV2(lease, "same-call"))
        .thenReturn(java.util.Optional.empty(), java.util.Optional.of(view));
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("candidate")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("digest")
            .build();
    when(refs.issue(eq(lease), eq("candidate"), eq("id"), eq(1), eq("digest"))).thenReturn(ref);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            refs,
            fence,
            Schedulers.immediate(),
            compiler,
            progress,
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("title", "x", "format", "native", "body", body);
    var use =
        ToolUseBlock.builder().id("same-call").name("prepare_document_create").input(input).build();
    var tool = tools.toolkit(lease, () -> true).getTool("prepare_document_create");
    var first =
        tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build()).block();
    var replay =
        tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build()).block();
    assertThat(replay.getOutput().toString()).isEqualTo(first.getOutput().toString());
    var changed = Map.<String, Object>of("title", "different", "format", "native", "body", body);
    assertThat(
            tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(changed).build())
                .block()
                .getOutput()
                .toString())
        .contains("call_conflict");
    var newCall =
        ToolUseBlock.builder().id("new-call").name("prepare_document_create").input(input).build();
    assertThat(
            tool.callAsync(ToolCallParam.builder().toolUseBlock(newCall).input(input).build())
                .block()
                .getOutput()
                .toString())
        .contains("stale_reference");
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(
      strings = {"prepare_document_edit", "revise_document_candidate"})
  void editAndReviseReplayBeforeResolvingStaleArtifact(String name) {
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var candidates = mock(DocumentCandidates.class);
    var refs = mock(ModelReferences.class);
    var fence = mock(TaskFence.class);
    var compiler =
        mock(com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ops =
        java.util.List.of(
            Map.of("type", "replace_artifact", "blockId", "block", "artifactRef", "old"));
    var compiled =
        java.util.List.of(
            Map.of("type", "replace_artifact", "blockId", "block", "artifactId", "real"));
    var issue =
        new com.donts.backend.knowledge.api.draft.DraftIssue(
            "stale_reference", "/artifactRef", "stale", null, Map.of());
    when(compiler.resolve(lease, ops))
        .thenReturn(compiled)
        .thenThrow(
            new com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException(
                issue));
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("ready")
            .candidateId("id")
            .candidateVersion(2)
            .digest("digest")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("candidate")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(2)
            .digest("digest")
            .build();
    when(refs.issue(eq(lease), eq("candidate"), eq("id"), eq(2), eq("digest"))).thenReturn(ref);
    when(refs.resolve(lease, "candidate", "candidate")).thenReturn(ref);
    when(candidates.prepareV2(eq(lease), eq("same-call"), any())).thenReturn(view);
    when(candidates.revise(eq(lease), eq("same-call"), eq(ref), any())).thenReturn(view);
    when(candidates.recordedV2(lease, "same-call"))
        .thenReturn(java.util.Optional.empty(), java.util.Optional.of(view));
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            refs,
            fence,
            Schedulers.immediate(),
            compiler,
            progress,
            ModelToolCallFixtures.memory());
    Map<String, Object> input =
        name.equals("prepare_document_edit")
            ? Map.of("documentId", "document", "baseRevision", 1, "operations", ops)
            : Map.of("candidateRef", "candidate", "operations", ops);
    var use = ToolUseBlock.builder().id("same-call").name(name).input(input).build();
    var tool = tools.toolkit(lease, () -> true).getTool(name);
    var first =
        tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build()).block();
    var replay =
        tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build()).block();
    assertThat(replay.getOutput().toString()).isEqualTo(first.getOutput().toString());
    var changed = new java.util.HashMap<>(input);
    changed.put("title", "different");
    assertThat(
            tool.callAsync(ToolCallParam.builder().toolUseBlock(use).input(changed).build())
                .block()
                .getOutput()
                .toString())
        .contains("call_conflict");
    var fresh = ToolUseBlock.builder().id("new-call").name(name).input(input).build();
    assertThat(
            tool.callAsync(ToolCallParam.builder().toolUseBlock(fresh).input(input).build())
                .block()
                .getOutput()
                .toString())
        .contains("stale_reference");
  }

  @Test
  void discardToolUsesExactCandidateReference() {
    CandidateTools old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    DocumentCandidates candidates = mock(DocumentCandidates.class);
    ModelReferences refs = mock(ModelReferences.class);
    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(1)).get());
    ExecutionLease lease =
        ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(1)
            .digest("hash")
            .build();
    when(refs.resolve(lease, "opaque", "candidate")).thenReturn(ref);
    var abandoned =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("abandoned")
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    when(candidates.discard(lease, "discard-call", ref, "cannot use")).thenReturn(abandoned);
    var tools =
        new CandidateToolsV2(
            old,
            candidates,
            refs,
            fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    Map<String, Object> input = Map.of("candidateRef", "opaque", "reason", "cannot use");
    var call =
        ToolUseBlock.builder()
            .id("discard-call")
            .name("discard_document_candidate")
            .input(input)
            .build();
    var result =
        tools
            .toolkit(lease, () -> true)
            .getTool("discard_document_candidate")
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("abandoned");
    verify(candidates).discard(lease, "discard-call", ref, "cannot use");
  }
}
