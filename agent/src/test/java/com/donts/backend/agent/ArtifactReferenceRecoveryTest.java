package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.application.contentedit.ContentEditCompiler;
import com.donts.backend.knowledge.application.exchange.MarkdownExchangeService;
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
      var expanded = (List<?>) ArtifactReferences.edits(sequence, List.of(ready), before);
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
  void malformedSourceReferencesReturnCandidateToolIssuesWithoutCreatingApproval() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var tools =
        new com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools(
            fixture.candidates,
            fixture.knowledge,
            fixture.tasks,
            reactor.core.scheduler.Schedulers.immediate());
    for (var operation :
        List.of(
            Map.of("type", "replace_artifact", "blockId", "diagram"),
            Map.of("type", "replace_artifact", "blockId", 12, "artifactId", "ready"))) {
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
          tools
              .toolkit(fixture.lease, () -> true)
              .getTool("prepare_document_edit")
              .callAsync(
                  io.agentscope.core.tool.ToolCallParam.builder()
                      .toolUseBlock(use)
                      .input(input)
                      .build())
              .block();
      assertThat(((io.agentscope.core.message.TextBlock) result.getOutput().getFirst()).getText())
          .contains("needs_correction", "ARTIFACT_REFERENCE_INVALID");
    }
    verifyNoInteractions(fixture.approvals);
  }

  @Test
  void malformedArtifactReferencesReturnControlledIssues() {
    for (var raw :
        List.of(
            Map.of("type", "replace_artifact", "blockId", "diagram"),
            Map.of("type", "replace_artifact", "blockId", 12, "artifactId", "ready"))) {
      assertThatThrownBy(() -> ArtifactReferences.edits(List.of(raw), List.of(ready), before))
          .isInstanceOf(ArtifactSourceException.class);
    }
    assertThatThrownBy(
            () ->
                ArtifactReferences.resolve(
                    Map.of("type", "artifact", "artifactId", "ready", "attrs", "not-an-object"),
                    List.of(ready)))
        .isInstanceOf(ArtifactSourceException.class);
  }
}
