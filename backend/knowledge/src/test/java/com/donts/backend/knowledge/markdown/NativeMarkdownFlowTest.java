package com.donts.backend.knowledge.markdown;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class NativeMarkdownFlowTest {
  /**
   * 真实 CommonMark 适配器，不替换 Markdown 语法或访问网络。
   */
  private final CommonMarkMarkdownCodec codec = new CommonMarkMarkdownCodec();

  @Test
  void tasksTablesAndNativeMarksPreviewAndRoundTripThroughOfficialExtensions() {
    String input =
        "# 标题 **粗体**\n\n- [x] 已完成\n  - [ ] 内层\n- [ ] 未完成\n\n"
            + "| 左列 | 右列 |\n| :--- | ---: |\n| a\\|b | ~~删除~~ |\n\n"
            + "> 引用 *斜体* [链接](https://example.com \"说明\")\n\n```java\nx();\n```\n";
    MarkdownImportResult imported = codec.parse(input);
    assertThat(imported.content().schemaVersion()).isEqualTo(4);
    assertThat(imported.warnings()).isEmpty();
    String json = JsonUtils.toJson(imported.content().editor());
    assertThat(json)
        .contains(
            "taskList",
            "taskItem",
            "checked",
            "tableHeader",
            "tableCell",
            "\"type\":\"link\"",
            "\"type\":\"bold\"");
    MarkdownExportResult exported = codec.render(imported.content());
    assertThat(exported.warnings()).isEmpty();
    MarkdownImportResult reopened = codec.parse(exported.markdown());
    assertThat(reopened.warnings()).isEmpty();
    assertThat(reopened.content().plainText()).isEqualTo(imported.content().plainText());
    assertThat(exported.markdown()).contains("[x]", "[ ]", "https://example.com");
  }

  @Test
  void resourcePlanHydratesTrustedMetadataAndPreservesNativeImageAndAttachmentFields() {
    String image = "11111111-1111-4111-8111-111111111111";
    String file = "22222222-2222-4222-8222-222222222222";
    MarkdownImportPlan plan =
        codec.prepare("![图 \\[一\\]](asset:" + image + ")\n\n[文档](asset:" + file + ")");
    assertThat(plan.assetIds()).containsExactly(image, file);
    assertThatThrownBy(() -> plan.resolve(List.of())).isInstanceOf(BusinessException.class);
    MarkdownImportResult result =
        plan.resolve(
            List.of(
                asset(file, "file.pdf", "application/pdf", 9),
                asset(image, "image.png", "image/png", 3)));
    assertThat(result.warnings()).isEmpty();
    assertThat(result.content().editor().children())
        .extracting(EditorNode::type)
        .containsExactly(EditorNodeType.ASSET_IMAGE, EditorNodeType.ATTACHMENT);
    assertThat(TiptapNodes.attributes(result.content().editor().children().getFirst()))
        .containsEntry("alt", "图 [一]")
        .containsEntry("filename", "image.png")
        .containsEntry("mimeType", "image/png")
        .containsEntry("size", 3L);
    assertThat(TiptapNodes.attributes(result.content().editor().children().getLast()))
        .containsEntry("filename", "file.pdf");
    MarkdownExportResult exported = codec.render(result.content());
    assertThat(exported.markdown()).contains("asset:" + image, "asset:" + file);
    MarkdownImportResult reopened =
        codec
            .prepare(exported.markdown())
            .resolve(
                List.of(
                    asset(file, "file.pdf", "application/pdf", 9),
                    asset(image, "image.png", "image/png", 3)));
    assertThat(reopened.content().assetReferences()).isEqualTo(result.content().assetReferences());
  }

  @Test
  void fullNativeEditorExportsWithExplicitLossAndPreservesReadableTextWithoutExecutableHtml()
      throws Exception {
    EditorNode editor;
    try (InputStream input =
        getClass().getResourceAsStream("/fixtures/native-editor/complete.json")) {
      editor =
          JsonUtils.fromJson(
              new String(input.readAllBytes(), StandardCharsets.UTF_8), EditorNode.class);
    }
    MarkdownExportResult exported = codec.render(new DocumentContent(4, editor));
    assertThat(exported.warnings()).extracting(MarkdownWarning::code).contains("lossy_format");
    assertThat(exported.markdown())
        .contains("折叠标题", "折叠内容", "左列", "右列", "作品", "图表", "manual.pdf", "图像说明");
    assertThat(exported.markdown()).doesNotContain("<script", "<iframe", "AWS_");
    assertThat(exported.warnings())
        .allSatisfy(warning -> assertThat(warning.desc()).doesNotContain("1111-4111", "work.html"));
  }

  @Test
  void githubAlertBlockquotesConvertToNativeCalloutsWhileRegularBlockquotesStayUntouched() {
    String input =
        "> [!NOTE] 默认说明\n\n"
            + "> [!TIP]\n> 建议先检查配置\n\n"
            + "> [!IMPORTANT] **重要**：保留行内格式\n\n"
            + "> [!WARNING]\n>\n> 警告第二段\n\n"
            + "> [!caution] 谨慎操作\n\n"
            + "> [!NOTE]紧贴文本不转换\n\n"
            + "> 普通引用保持不变\n";
    MarkdownImportResult imported = codec.parse(input);
    assertThat(imported.warnings()).isEmpty();
    List<EditorNode> nodes = imported.content().editor().children();
    assertThat(nodes)
        .extracting(EditorNode::type)
        .containsExactly(
            EditorNodeType.CALLOUT,
            EditorNodeType.CALLOUT,
            EditorNodeType.CALLOUT,
            EditorNodeType.CALLOUT,
            EditorNodeType.CALLOUT,
            EditorNodeType.BLOCKQUOTE,
            EditorNodeType.BLOCKQUOTE);
    assertThat(nodes.subList(0, 5))
        .extracting(node -> TiptapNodes.attributes(node).get("kind"))
        .containsExactly("note", "tip", "tip", "warning", "warning");
    assertThat(nodes.get(0).children().getFirst().children().getFirst().text()).isEqualTo("默认说明");
    assertThat(nodes.get(1).children().getFirst().children().getFirst().text())
        .isEqualTo("建议先检查配置");
    assertThat(nodes.get(2).children().getFirst().children().getFirst().text()).isEqualTo("重要");
    assertThat(nodes.get(3).children()).hasSize(1);
    assertThat(nodes.get(3).children().getFirst().children().getFirst().text()).isEqualTo("警告第二段");
    assertThat(nodes.get(4).children().getFirst().children().getFirst().text()).isEqualTo("谨慎操作");
    assertThat(nodes.get(5).children().getFirst().children().getFirst().text())
        .isEqualTo("[!NOTE]紧贴文本不转换");
    assertThat(nodes.get(6).children().getFirst().children().getFirst().text())
        .isEqualTo("普通引用保持不变");
  }

  private AssetView asset(String id, String name, String type, long size) {
    return AssetView.builder()
        .id(id)
        .fileName(name)
        .contentType(type)
        .size(size)
        .sha256("a".repeat(64))
        .createdAt(Instant.parse("2026-11-07T00:00:00Z"))
        .build();
  }
}
