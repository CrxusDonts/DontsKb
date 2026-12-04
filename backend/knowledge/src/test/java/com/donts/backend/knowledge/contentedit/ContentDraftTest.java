package com.donts.backend.knowledge.contentedit;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.application.contentdraft.ContentDrafts;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class ContentDraftTest {
  final ContentDrafts drafts =
      new ContentDrafts(
          new MarkdownExchangeService(
              new CommonMarkMarkdownCodec(),
              mock(DocumentService.class),
              mock(ObjectProvider.class)),
          new com.donts.backend.knowledge.application.content.DocumentAssetValidator(
              mock(ObjectProvider.class)));
  final String operation = "11111111-1111-4111-8111-111111111111";

  @Test
  void expandedArtifactReferencesUseDocumentBudgetWithoutRelaxingRawInlineLimit() {
    var node =
        Map.of(
            "type",
            "codeBlock",
            "attrs",
            Map.of("language", "mermaid"),
            "content",
            List.of(Map.of("type", "text", "text", "x".repeat(40000))));
    var body = Map.of("type", "doc", "content", List.of(node, node));
    assertThat(drafts.prepare("owner", operation, "native", body).issues()).isNotEmpty();
    var expanded = drafts.prepareExpanded("owner", operation, "native", body);
    assertThat(expanded.issues()).isEmpty();
    var edits = List.of(Map.of("type", "insert_blocks", "nodes", List.of(node, node)));
    assertThat(drafts.operations("owner", operation, edits, expanded.content()).issues())
        .isNotEmpty();
    assertThat(drafts.operationsExpanded("owner", operation, edits, expanded.content()).issues())
        .isEmpty();
  }

  @Test
  void markdownCreatesNativeHeadingMarksAndTable() {
    var result =
        drafts.prepare(
            "owner",
            operation,
            "markdown",
            "# 标题\n\n**重点**\n\n| 项目 | 说明 |\n| --- | --- |\n| A | B |");
    assertThat(result.issues()).isEmpty();
    String json = JsonUtils.toJson(result.content());
    assertThat(json).contains("\"heading\"", "\"bold\"", "\"table\"").doesNotContain("**重点**");
  }

  @Test
  void invalidRatiosReturnPreciseIssueAndNoCandidateContent() {
    Map<String, Object> body = columns(List.of(70, 50));
    var result = drafts.prepare("owner", operation, "native", body);
    assertThat(result.content()).isNull();
    assertThat(result.issues())
        .singleElement()
        .satisfies(
            issue -> {
              assertThat(issue.code()).isEqualTo("COLUMN_RATIOS_SUM_INVALID");
              assertThat(issue.path()).isEqualTo("/body/content/0/attrs/ratios");
              assertThat(issue.expected()).containsEntry("sum", 100);
            });
  }

  @Test
  void correctedNativeContentGetsStableIdsWithoutChangingUserData() {
    var result = drafts.prepare("owner", operation, "native", columns(List.of(60, 40)));
    var replay = drafts.prepare("owner", operation, "native", columns(List.of(60, 40)));
    assertThat(result.issues()).isEmpty();
    assertThat(result.content().editor().children().getFirst().children()).hasSize(2);
    assertThat(JsonUtils.toJson(result.content())).isEqualTo(JsonUtils.toJson(replay.content()));
    assertThat(result.content().editor().children().getFirst().blockId()).isNotBlank();
  }

  @Test
  void unknownFieldsAreNotSilentlyDropped() {
    var result =
        drafts.prepare(
            "owner",
            operation,
            "native",
            Map.of(
                "type", "doc", "content", List.of(Map.of("type", "paragraph", "script", "bad"))));
    assertThat(result.content()).isNull();
    assertThat(result.issues())
        .anySatisfy(issue -> assertThat(issue.path()).isEqualTo("/body/content/0/script"));
  }

  @Test
  void malformedStructureAndBudgetReturnBoundedDiagnostics() {
    var malformed =
        drafts.prepare(
            "owner",
            operation,
            "native",
            Map.of(
                "type", "doc", "content", List.of(Map.of("type", "table", "content", List.of()))));
    assertThat(malformed.content()).isNull();
    assertThat(malformed.issues()).isNotEmpty();
    var tooLarge = drafts.prepare("owner", operation, "markdown", "字".repeat(70000));
    assertThat(tooLarge.content()).isNull();
    assertThat(tooLarge.issues())
        .anySatisfy(issue -> assertThat(issue.code()).isEqualTo("PAYLOAD_TOO_LARGE"));
  }

  @Test
  void typedInsertOperationsValidateNodesAndGenerateStableIdentities() {
    Object columnsNode = ((List<?>) columns(List.of(70, 50)).get("content")).getFirst();
    var invalid =
        drafts.operations(
            "owner",
            operation,
            List.of(Map.of("type", "insert_blocks", "nodes", List.of(columnsNode))),
            null);
    assertThat(invalid.issues())
        .singleElement()
        .satisfies(
            issue -> assertThat(issue.path()).isEqualTo("/operations/0/nodes/0/attrs/ratios"));
    Object validNode = ((List<?>) columns(List.of(60, 40)).get("content")).getFirst();
    var valid =
        drafts.operations(
            "owner",
            operation,
            List.of(Map.of("type", "insert_blocks", "nodes", List.of(validNode))),
            null);
    assertThat(valid.issues()).isEmpty();
    assertThat(valid.operations()).hasSize(1);
    assertThat(JsonUtils.toJson(valid.operations())).contains("blockId", "保留的文字");
  }

  @Test
  void assetDependencyCannotBeBypassedByNativeDraft() {
    Object body =
        Map.of(
            "type",
            "doc",
            "content",
            List.of(
                Map.of(
                    "type",
                    "assetImage",
                    "attrs",
                    Map.of(
                        "assetId",
                        "22222222-2222-4222-8222-222222222222",
                        "filename",
                        "image.png",
                        "mimeType",
                        "image/png",
                        "size",
                        1))));
    assertThatThrownBy(() -> drafts.prepare("owner", operation, "native", body))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  static Map<String, Object> columns(List<Integer> ratios) {
    Map<String, Object> paragraph =
        Map.of("type", "paragraph", "content", List.of(Map.of("type", "text", "text", "保留的文字")));
    Map<String, Object> column = Map.of("type", "column", "content", List.of(paragraph));
    return Map.of(
        "type",
        "doc",
        "content",
        List.of(
            Map.of(
                "type",
                "columns",
                "attrs",
                Map.of("ratios", ratios),
                "content",
                List.of(column, column))));
  }
}
