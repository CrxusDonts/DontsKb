package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.application.contentedit.ContentEditCompiler;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class ArtifactReferenceRecoveryTest {
  final Map<String, Object> oldAttrs =
      Map.of(
          "blockId",
          "diagram",
          "title",
          "原标题",
          "sourceAssetId",
          "11111111-1111-4111-8111-111111111111",
          "previewAssetId",
          "22222222-2222-4222-8222-222222222222",
          "widthPercent",
          100);
  final DocumentContent before =
      new DocumentContent(
          4, new DocNode(List.of(TiptapNodes.node("diagram", oldAttrs, null, null, null))));
  final DocumentArtifact ready =
      DocumentArtifact.builder()
          .id("ready")
          .version(1)
          .state(ArtifactState.READY)
          .node(
              Map.of(
                  "type",
                  "diagram",
                  "attrs",
                  Map.of(
                      "title",
                      "新作品标题",
                      "sourceAssetId",
                      "33333333-3333-4333-8333-333333333333",
                      "previewAssetId",
                      "44444444-4444-4444-8444-444444444444")))
          .build();

  @Test
  void wholeSourceReplacementAndDisplayPatchComposeInBothOrders() {
    var display =
        Map.of(
            "type",
            "set_attributes",
            "blockId",
            "diagram",
            "attributes",
            Map.of("widthPercent", 50, "title", "新显示标题"));
    var replace = Map.of("type", "replace_artifact", "blockId", "diagram", "artifactId", "ready");
    for (var sequence : List.of(List.of(display, replace), List.of(replace, display))) {
      var expanded =
          (List<?>) ArtifactReferences.edits(sequence, List.of(ready), "document", before);
      var operations =
          expanded.stream()
              .map(raw -> JsonUtils.fromJson(JsonUtils.toJson(raw), ContentEditOperation.class))
              .toList();
      var plan = new ContentEditPlan("11111111-1111-4111-8111-111111111111", 1, null, operations);
      var compiler = new ContentEditCompiler(mock(MarkdownExchangeService.class));
      var changed =
          compiler
              .compile(
                  Document.create("owner", "标题", before, Instant.EPOCH),
                  plan,
                  compiler.requestHash(plan))
              .content()
              .editor()
              .children()
              .getFirst();
      assertThat(TiptapNodes.attributes(changed))
          .containsEntry("widthPercent", 50)
          .containsEntry("title", "新显示标题")
          .containsEntry("sourceAssetId", "33333333-3333-4333-8333-333333333333")
          .containsEntry("previewAssetId", "44444444-4444-4444-8444-444444444444");
    }
  }

  @Test
  void localReplacementChecksTheOriginalBlockButAllowsUnrelatedChangesAndExplicitCopies() {
    var original = before.editor().children().getFirst();
    var tracked =
        ready.toBuilder()
            .sourceOrigin(
                new ArtifactOrigin(
                    "document",
                    "diagram",
                    DocumentArtifacts.hash(JsonUtils.toCanonicalJson(original)),
                    false))
            .build();
    var replace = Map.of("type", "replace_artifact", "blockId", "diagram", "artifactId", "ready");
    var changedAttrs = new HashMap<>(oldAttrs);
    changedAttrs.put("sourceAssetId", "99999999-9999-4999-8999-999999999999");
    var changed =
        new DocumentContent(
            4, new DocNode(List.of(TiptapNodes.node("diagram", changedAttrs, null, null, null))));
    assertThatThrownBy(
            () -> ArtifactReferences.edits(List.of(replace), List.of(tracked), "document", changed))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            failure -> assertThat(failure.getIssue().code()).isEqualTo("artifact_source_changed"));
    assertThatThrownBy(
            () -> ArtifactReferences.edits(List.of(replace), List.of(tracked), "other", before))
        .isInstanceOf(ArtifactSourceException.class);

    var unrelated =
        new DocumentContent(
            4,
            new DocNode(
                List.of(
                    TiptapNodes.node("paragraph", Map.of("blockId", "intro"), null, null, null),
                    original)));
    assertThat(ArtifactReferences.edits(List.of(replace), List.of(tracked), "document", unrelated))
        .isInstanceOf(List.class);

    var copy =
        Map.of(
            "type",
            "insert_blocks",
            "nodes",
            List.of(
                Map.of(
                    "type",
                    "artifact",
                    "artifactId",
                    "ready",
                    "attrs",
                    Map.of("blockId", "copy"))));
    var expanded =
        (List<?>) ArtifactReferences.edits(List.of(copy), List.of(tracked), "document", changed);
    assertThat(expanded.toString())
        .contains("blockId=copy", "33333333-3333-4333-8333-333333333333");
  }

  @Test
  void duplicateLocalReplacementsCannotSilentlyDiscardTheFirstPatch() {
    var original = before.editor().children().getFirst();
    var tracked =
        ready.toBuilder()
            .sourceOrigin(
                new ArtifactOrigin(
                    "document",
                    "diagram",
                    DocumentArtifacts.hash(JsonUtils.toCanonicalJson(original)),
                    false))
            .build();
    var other = tracked.toBuilder().id("other").build();
    var replace = Map.of("type", "replace_artifact", "blockId", "diagram", "artifactId", "ready");
    var second = Map.of("type", "replace_artifact", "blockId", "diagram", "artifactId", "other");
    var layout =
        Map.of(
            "type", "set_attributes",
            "blockId", "diagram",
            "attributes", Map.of("widthPercent", 70));
    var withLayout =
        (List<?>)
            ArtifactReferences.edits(
                List.of(replace, layout), List.of(tracked), "document", before);
    assertThat(withLayout).hasSize(2);
    assertThatThrownBy(
            () ->
                ArtifactReferences.edits(
                    List.of(replace, layout, second), List.of(tracked, other), "document", before))
        .isInstanceOfSatisfying(
            ArtifactSourceException.class,
            failure -> {
              assertThat(failure.getIssue().code()).isEqualTo("artifact_replacement_duplicate");
              assertThat(failure.getIssue().path()).isEqualTo("/operations/2");
              assertThat(failure.getIssue().message()).contains("revise_document_artifact");
            });
  }

  @Test
  void malformedSourceReferencesReturnCandidateToolIssuesWithoutCreatingApproval() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var readTools =
        new com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools(
            fixture.candidates,
            fixture.knowledge,
            fixture.tasks,
            reactor.core.scheduler.Schedulers.immediate(),
            null);
    var rows =
        new HashMap<String, com.donts.backend.agent.application.content.dto.ModelReference>();
    var referenceStore =
        new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
          public com.donts.backend.agent.application.content.dto.ModelReference insert(
              com.donts.backend.agent.application.content.dto.ModelReference value) {
            rows.put(value.ref(), value);
            return value;
          }

          public Optional<com.donts.backend.agent.application.content.dto.ModelReference> find(
              String ref) {
            return Optional.ofNullable(rows.get(ref));
          }
        };
    var references =
        new com.donts.backend.agent.application.content.ModelReferences(
            referenceStore, fixture.tasks);
    var currentTools =
        new CandidateToolFixtures(
            readTools,
            fixture.candidates,
            references,
            fixture.tasks,
            reactor.core.scheduler.Schedulers.immediate(),
            new com.donts.backend.agent.application.content.artifact.ModelArtifactReferences(
                references,
                mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class)),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    for (var operation :
        List.of(
            Map.of("type", "replace_artifact", "blockId", "diagram"),
            Map.of("type", "replace_artifact", "blockId", 12, "artifactRef", "missing"))) {
      String document = UUID.randomUUID().toString();
      when(fixture.knowledge.readSnapshot(any(), eq(document)))
          .thenReturn(
              com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot.builder()
                  .id(document)
                  .title("标题")
                  .revision(1)
                  .content(before)
                  .tags(List.of())
                  .build());
      Map<String, Object> input =
          Map.of("documentId", document, "baseRevision", 1, "operations", List.of(operation));
      var use =
          io.agentscope.core.message.ToolUseBlock.builder()
              .id(UUID.randomUUID().toString())
              .name("prepare_document_edit")
              .input(input)
              .build();
      var result =
          currentTools
              .toolkit(fixture.lease, () -> true)
              .getTool("prepare_document_edit")
              .callAsync(
                  io.agentscope.core.tool.ToolCallParam.builder()
                      .toolUseBlock(use)
                      .input(input)
                      .build())
              .block();
      assertThat(((io.agentscope.core.message.TextBlock) result.getOutput().getFirst()).getText())
          .contains("needs_correction", "stale_reference");
    }
    verifyNoInteractions(fixture.approvals);
  }

  @Test
  void malformedArtifactReferencesReturnControlledIssues() {
    for (var raw :
        List.of(
            Map.of("type", "replace_artifact", "blockId", "diagram"),
            Map.of("type", "replace_artifact", "blockId", 12, "artifactId", "ready"))) {
      assertThatThrownBy(
              () -> ArtifactReferences.edits(List.of(raw), List.of(ready), "document", before))
          .isInstanceOf(ArtifactSourceException.class);
    }
    assertThatThrownBy(
            () ->
                ArtifactReferences.resolve(
                    Map.of("type", "artifact", "artifactId", "ready", "attrs", "not-an-object"),
                    List.of(ready)))
        .isInstanceOf(ArtifactSourceException.class);
  }

  @Test
  void artifactReferenceDoesNotSwallowAuthenticationFailure() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var referenceStore =
        mock(com.donts.backend.agent.application.content.port.ModelReferenceStore.class);
    when(referenceStore.find("opaque"))
        .thenThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.UNAUTHENTICATED));
    var references =
        new com.donts.backend.agent.application.content.ModelReferences(
            referenceStore, fixture.tasks);
    var resolver =
        new com.donts.backend.agent.application.content.artifact.ModelArtifactReferences(
            references, mock(DocumentArtifacts.class));
    assertThatThrownBy(
            () ->
                resolver.resolve(
                    fixture.lease, Map.of("type", "artifact", "artifactRef", "opaque")))
        .isInstanceOfSatisfying(
            com.donts.backend.common.error.BusinessException.class,
            error ->
                assertThat(error.getCode())
                    .isEqualTo(com.donts.backend.common.error.ErrorCode.UNAUTHENTICATED));
  }
}
