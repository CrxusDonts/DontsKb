package com.donts.backend.knowledge.editor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class NativeEditorFlowTest {
  @Test
  void realSchemaTenFixtureRoundTripsEveryNodeMarkAttributeAndExplicitNullWithoutTranslation()
      throws IOException {
    String json = fixture();
    EditorNode editor = JsonUtils.fromJson(json, EditorNode.class);
    DocumentContent content = new DocumentContent(4, editor);
    assertThat(JsonUtils.fromJson(JsonUtils.toJson(editor), Map.class))
        .isEqualTo(JsonUtils.fromJson(json, Map.class));
    assertThat(JsonUtils.fromJson(JsonUtils.toJson(content), DocumentContent.class))
        .isEqualTo(content);
    assertThat(content.plainText()).contains("样式", "引用标签", "左格", "图像说明", "manual.pdf", "作品", "图表");
    assertThat(content.plainText()).doesNotContain("https://", "1111-4111", "image/png");
    assertThat(content.nativeAssetReferences())
        .extracting(EditorAssetReference::usage)
        .containsExactly(
            EditorAssetUsage.IMAGE,
            EditorAssetUsage.ATTACHMENT,
            EditorAssetUsage.HTML_EMBED,
            EditorAssetUsage.DIAGRAM_SOURCE,
            EditorAssetUsage.DIAGRAM_PREVIEW);
    assertThat(content.assetReferences())
        .extracting(reference -> reference.image())
        .containsExactly(true, false, false, false, true);
    assertError(() -> new DocumentContent(3, editor));
    assertError(() -> new DocumentContent(4, null));
    Map<String, Object> attributes = new LinkedHashMap<>();
    attributes.put("blockId", "copy");
    attributes.put("textAlign", null);
    EditorNode copied = TiptapNodes.node("paragraph", attributes, null, null, null);
    attributes.put("textAlign", "right");
    assertThat(TiptapNodes.attributes(copied)).containsEntry("textAlign", null);
    assertThatThrownBy(() -> TiptapNodes.attributes(copied).put("textAlign", "right"))
        .isInstanceOf(UnsupportedOperationException.class);
  }

  @Test
  void rejectsUnknownFieldsWrongScalarTypesUnsafeMarksAndDuplicateIdentities() {
    List<String> invalid =
        List.of(
            "{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p\",\"unexpected\":1}}",
            "{\"type\":\"heading\",\"attrs\":{\"blockId\":\"p\",\"level\":1.9}}",
            "{\"type\":\"heading\",\"attrs\":{\"blockId\":\"p\",\"level\":\"1\"}}",
            "{\"type\":\"taskItem\",\"attrs\":{\"blockId\":\"p\",\"checked\":1}}",
            "{\"type\":\"text\",\"text\":\"x\",\"marks\":[{\"type\":\"link\",\"attrs\":{\"href\":\"javascript:alert(1)\"}}]}",
            "{\"type\":\"text\",\"text\":\"x\",\"marks\":[{\"type\":\"textColor\",\"attrs\":{\"color\":\"red\"}}]}",
            "{\"type\":\"text\",\"text\":\"x\",\"marks\":[{\"type\":\"bold\",\"attrs\":{\"url\":\"x\"}}]}");
    for (String node : invalid) {
      assertError(() -> body(List.of(JsonUtils.fromJson(node, EditorNode.class))));
    }
    assertError(() -> body(List.of(paragraph("same", "a"), paragraph("same", "b"))));
    assertError(
        () ->
            body(
                List.of(
                    TiptapNodes.node(
                        "paragraph",
                        Map.of("blockId", "p"),
                        null,
                        List.of(
                            TiptapNodes.node(
                                "text",
                                null,
                                "x",
                                null,
                                List.of(
                                    new EditorMark("code", null), new EditorMark("bold", null)))),
                        null))));
    assertError(
        () ->
            body(
                List.of(
                    TiptapNodes.node(
                        "paragraph",
                        Map.of("blockId", "p"),
                        null,
                        List.of(
                            TiptapNodes.node(
                                "text",
                                null,
                                "x",
                                null,
                                List.of(
                                    new EditorMark("bold", null), new EditorMark("bold", null)))),
                        null))));
  }

  @Test
  void rejectsWrongParentRolesMalformedDetailsAndNestedColumns() {
    EditorNode p = paragraph("p", "x");
    assertError(() -> body(List.of(node("listItem", "i", List.of(p)))));
    assertError(() -> body(List.of(node("taskList", "t", List.of(p)))));
    assertError(() -> body(List.of(node("details", "d", List.of(p)))));
    assertError(() -> body(List.of(node("column", "c", List.of(p)))));
    EditorNode columns =
        TiptapNodes.node(
            "columns",
            Map.of("blockId", "cs", "ratios", List.of(50, 50)),
            null,
            List.of(
                node("column", "c1", List.of(p)),
                node("column", "c2", List.of(paragraph("p2", "y")))),
            null);
    assertError(
        () ->
            body(
                List.of(
                    TiptapNodes.node(
                        "columns",
                        Map.of("blockId", "outer", "ratios", List.of(50, 50)),
                        null,
                        List.of(
                            node("column", "a", List.of(columns)),
                            node("column", "b", List.of(paragraph("p3", "z")))),
                        null))));
    assertError(
        () ->
            body(
                List.of(
                    TiptapNodes.node(
                        "columns",
                        Map.of("blockId", "cs", "ratios", List.of(50, 30)),
                        null,
                        columns.content(),
                        null))));
  }

  @Test
  void fullHundredByHundredTableFitsBudgetWhileHolesSpansAndOversizeGeometryFail() {
    List<EditorNode> rows = new ArrayList<>();
    for (int row = 0; row < 100; row++) {
      List<EditorNode> cells = new ArrayList<>();
      for (int col = 0; col < 100; col++) {
        String suffix = row + "-" + col;
        cells.add(
            TiptapNodes.node(
                "tableCell",
                Map.of("blockId", "cell-" + suffix, "colspan", 1, "rowspan", 1),
                null,
                List.of(paragraph("p-" + suffix, "值")),
                null));
      }
      rows.add(node("tableRow", "row-" + row, cells));
    }
    assertThat(body(List.of(node("table", "table", rows))).plainText()).contains("值\t值");
    List<EditorNode> brokenRows = new ArrayList<>(rows);
    brokenRows.set(0, node("tableRow", "row-0", rows.getFirst().content().subList(0, 99)));
    assertError(() -> body(List.of(node("table", "table", brokenRows))));
    assertError(
        () ->
            body(
                List.of(
                    node(
                        "table",
                        "table",
                        List.of(
                            node(
                                "tableRow",
                                "r",
                                List.of(
                                    TiptapNodes.node(
                                        "tableCell",
                                        Map.of("blockId", "c", "colspan", 1, "rowspan", 2),
                                        null,
                                        List.of(paragraph("p", "x")),
                                        null))))))));
  }

  @Test
  void mergedCellsCanCoverAnOtherwiseEmptyRowButUncoveredRowsRemainInvalid() {
    EditorNode spanning =
        TiptapNodes.node(
            "tableCell",
            Map.of("blockId", "span", "colspan", 2, "rowspan", 2),
            null,
            List.of(paragraph("cell-paragraph", "合并格")),
            null);
    EditorNode first = node("tableRow", "first", List.of(spanning));
    EditorNode omitted =
        TiptapNodes.node("tableRow", Map.of("blockId", "second"), null, null, null);
    EditorNode empty = node("tableRow", "second", List.of());
    for (EditorNode covered : List.of(omitted, empty)) {
      DocumentContent content = body(List.of(node("table", "table", List.of(first, covered))));
      assertThat(content.plainText()).contains("合并格");
      assertThat(JsonUtils.fromJson(JsonUtils.toJson(content), DocumentContent.class))
          .isEqualTo(content);
    }
    EditorNode ordinary = node("tableCell", "ordinary", List.of(paragraph("ordinary-p", "值")));
    EditorNode row = node("tableRow", "ordinary-r", List.of(ordinary));
    assertError(() -> body(List.of(node("table", "uncovered", List.of(row, empty)))));
    assertError(() -> body(List.of(node("table", "no-cells", List.of(empty)))));
    assertError(() -> body(List.of(node("table", "empty-first", List.of(empty, row)))));
  }

  @Test
  void nativeBudgetsRejectBadUnicodeDeepTreesTooMuchTextAndMoreThanHundredUniqueAssets() {
    assertError(() -> body(List.of(paragraph("p", "bad\0"))));
    assertError(() -> body(List.of(paragraph("p", String.valueOf((char) 0xD800)))));
    assertThat(body(List.of(paragraph("p", "a".repeat(1_048_576)))).plainText()).hasSize(1_048_576);
    assertError(() -> body(List.of(paragraph("p", "a".repeat(1_048_577)))));
    EditorNode nested = paragraph("p", "x");
    for (int level = 0; level < 65; level++) {
      nested = node("blockquote", "quote-" + level, List.of(nested));
    }
    EditorNode tooDeep = nested;
    assertError(() -> body(List.of(tooDeep)));
    List<EditorNode> assets = new ArrayList<>();
    for (int i = 0; i < 101; i++) {
      assets.add(
          TiptapNodes.node(
              "attachment",
              Map.of(
                  "blockId",
                  "asset-" + i,
                  "assetId",
                  String.format("%08x-1111-4111-8111-111111111111", i),
                  "filename",
                  "file",
                  "mimeType",
                  "text/plain",
                  "size",
                  0),
              null,
              null,
              null));
    }
    assertError(() -> body(assets));
  }

  @Test
  void nativeReferencesValidateAllRolesAndDeclaredMetadataInOneOwnedBatch() throws IOException {
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> provider = mock(ObjectProvider.class);
    AssetApi api = mock(AssetApi.class);
    when(provider.getIfAvailable()).thenReturn(api);
    DocumentContent content =
        new DocumentContent(4, JsonUtils.fromJson(fixture(), EditorNode.class));
    List<String> ids =
        content.assetReferences().stream().map(reference -> reference.assetId()).toList();
    List<AssetView> metadata =
        List.of(
            asset(ids.get(0), "image.png", "image/png", 3),
            asset(ids.get(1), "manual.pdf", "application/pdf", 4),
            asset(ids.get(2), "work.html", "text/html", 5),
            asset(ids.get(3), "diagram.drawio", "text/plain", 10),
            asset(ids.get(4), "preview.png", "image/png", 11));
    when(api.requireOwned("alice", ids)).thenReturn(byId(metadata));
    assertThat(new DocumentAssetValidator(provider).validateOwned("alice", content))
        .isEqualTo(metadata);
    verify(api).requireOwned("alice", ids);
  }

  @Test
  void nativeMetadataMismatchWrongHtmlOrDiagramUseAndMissingOwnershipAreRejected()
      throws IOException {
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> provider = mock(ObjectProvider.class);
    AssetApi api = mock(AssetApi.class);
    when(provider.getIfAvailable()).thenReturn(api);
    DocumentContent content =
        new DocumentContent(4, JsonUtils.fromJson(fixture(), EditorNode.class));
    List<String> ids =
        content.assetReferences().stream().map(reference -> reference.assetId()).toList();
    List<AssetView> correct =
        List.of(
            asset(ids.get(0), "image.png", "image/png", 3),
            asset(ids.get(1), "manual.pdf", "application/pdf", 4),
            asset(ids.get(2), "work.html", "text/html", 5),
            asset(ids.get(3), "diagram.drawio", "text/plain", 10),
            asset(ids.get(4), "preview.png", "image/png", 11));
    DocumentAssetValidator validator = new DocumentAssetValidator(provider);
    when(api.requireOwned("alice", ids)).thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    assertCode(ErrorCode.NOT_FOUND, () -> validator.validateOwned("alice", content));
    // 声明元数据分别变更，防止只校验其中一个字段仍使整例通过。
    for (int index = 0; index < 3; index++) {
      AssetView original = correct.get(index);
      List<AssetView> replacements =
          List.of(
              asset(
                  original.id(),
                  original.fileName() + "changed",
                  original.contentType(),
                  original.size()),
              asset(
                  original.id(), original.fileName(), "application/octet-stream", original.size()),
              asset(
                  original.id(), original.fileName(), original.contentType(), original.size() + 1));
      for (AssetView replacement : replacements) {
        List<AssetView> wrong = new ArrayList<>(correct);
        wrong.set(index, replacement);
        doReturn(byId(wrong)).when(api).requireOwned("alice", ids);
        assertError(() -> validator.validateOwned("alice", content));
      }
    }
    for (int index = 3; index < 5; index++) {
      List<AssetView> wrong = new ArrayList<>(correct);
      AssetView original = correct.get(index);
      wrong.set(
          index,
          asset(
              original.id(),
              original.fileName(),
              index == 3 ? "image/png" : "image/jpeg",
              original.size()));
      doReturn(byId(wrong)).when(api).requireOwned("alice", ids);
      assertError(() -> validator.validateOwned("alice", content));
    }
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> disabled = mock(ObjectProvider.class);
    assertCode(
        ErrorCode.DEPENDENCY_UNAVAILABLE,
        () -> new DocumentAssetValidator(disabled).validateOwned("alice", content));
    new DocumentAssetValidator(disabled).validateOwned("alice", body(List.of(paragraph("p", "x"))));
  }

  private String fixture() throws IOException {
    try (InputStream input =
        getClass().getResourceAsStream("/fixtures/native-editor/complete.json")) {
      return new String(input.readAllBytes(), StandardCharsets.UTF_8);
    }
  }

  private EditorNode paragraph(String id, String text) {
    return TiptapNodes.node(
        "paragraph",
        Map.of("blockId", id),
        null,
        text.isEmpty() ? null : List.of(TiptapNodes.node("text", null, text, null, null)),
        null);
  }

  private EditorNode node(String type, String id, List<EditorNode> children) {
    return TiptapNodes.node(type, Map.of("blockId", id), null, children, null);
  }

  private DocumentContent body(List<EditorNode> blocks) {
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, blocks, null));
  }

  private static Map<String, AssetView> byId(List<AssetView> assets) {
    Map<String, AssetView> result = new LinkedHashMap<>();
    for (AssetView asset : assets) {
      result.put(asset.id(), asset);
    }
    return result;
  }

  private AssetView asset(String id, String filename, String mime, long size) {
    return AssetView.builder()
        .id(id)
        .fileName(filename)
        .contentType(mime)
        .size(size)
        .sha256("a".repeat(64))
        .createdAt(Instant.parse("2026-11-07T00:00:00Z"))
        .build();
  }

  private void assertError(ThrowingCallable action) {
    assertCode(ErrorCode.INVALID_INPUT, action);
  }

  private void assertCode(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .satisfies(
            error -> {
              Throwable business = error;
              while (!(business instanceof BusinessException) && business.getCause() != null) {
                business = business.getCause();
              }
              assertThat(business)
                  .isInstanceOfSatisfying(
                      BusinessException.class,
                      failure -> assertThat(failure.getCode()).isEqualTo(code));
            });
  }
}
