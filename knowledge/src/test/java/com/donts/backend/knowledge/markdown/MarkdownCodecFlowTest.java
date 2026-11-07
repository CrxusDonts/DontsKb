package com.donts.backend.knowledge.markdown;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.exchange.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownWarning;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;

class MarkdownCodecFlowTest {
  /**
   * 使用真实 CommonMark 解析器和 Markdown 渲染器，不替换转换规则或访问外网。
   */
  private final CommonMarkMarkdownCodec codec = new CommonMarkMarkdownCodec();

  @Test
  void importsNestedRichBlocksLinksAndAllMarksAsVersionFour() {
    MarkdownImportResult result = codec.parse(richMarkdown());
    List<EditorNode> nodes = flattened(result.content().editor());
    assertThat(result.content().schemaVersion()).isEqualTo(4);
    assertThat(result.warnings()).isEmpty();
    assertThat(nodes)
        .extracting(EditorNode::type)
        .contains(
            EditorNodeType.HEADING,
            EditorNodeType.PARAGRAPH,
            EditorNodeType.BLOCKQUOTE,
            EditorNodeType.BULLET_LIST,
            EditorNodeType.ORDERED_LIST,
            EditorNodeType.LIST_ITEM,
            EditorNodeType.CODE_BLOCK,
            EditorNodeType.HORIZONTAL_RULE,
            EditorNodeType.HARD_BREAK,
            EditorNodeType.TEXT);
    assertThat(
            nodes.stream()
                .filter(node -> node.type().equals(EditorNodeType.ORDERED_LIST))
                .findFirst()
                .map(node -> attribute(node, "start"))
                .orElseThrow())
        .isEqualTo(3);
    assertThat(
            nodes.stream()
                .filter(node -> node.type().equals(EditorNodeType.CODE_BLOCK))
                .findFirst()
                .map(node -> attribute(node, "language"))
                .orElseThrow())
        .isEqualTo("java");
    EditorMark link =
        nodes.stream()
            .flatMap(node -> node.styles().stream())
            .filter(mark -> mark.type().equals("link"))
            .findFirst()
            .orElseThrow();
    assertThat(link.attrs().get("href")).isEqualTo("https://example.com/path?q=1");
    assertThat(link.attrs().get("title")).isEqualTo("链接标题");
    assertThat(
            nodes.stream().flatMap(node -> node.styles().stream()).map(EditorMark::type).toList())
        .contains("bold", "italic", "strike", "code");
    Set<Object> ids = new HashSet<>();
    for (EditorNode node : nodes) {
      if (node.blockId() != null) {
        assertThat(ids.add(node.blockId())).isTrue();
      }
    }
    assertThat(ids.size()).isGreaterThan(8);
  }

  @Test
  void richMarkdownRoundTripPreservesStructureAndTextWhileGeneratingFreshBlockIds() {
    MarkdownImportResult first = codec.parse(richMarkdown());
    MarkdownExportResult exported = codec.render(first.content());
    MarkdownImportResult reopened = codec.parse(exported.markdown());
    assertThat(exported.warnings()).isEmpty();
    assertThat(reopened.warnings()).isEmpty();
    assertThat(reopened.content().plainText()).isEqualTo(first.content().plainText());
    assertThat(structure(reopened.content().editor()))
        .isEqualTo(structure(first.content().editor()));
    List<String> originalIds =
        flattened(first.content().editor()).stream()
            .filter(node -> node.blockId() != null)
            .map(node -> node.blockId())
            .toList();
    assertThat(
            flattened(reopened.content().editor()).stream()
                .filter(node -> node.blockId() != null)
                .map(node -> node.blockId())
                .toList())
        .doesNotContainAnyElementsOf(originalIds);
  }

  @Test
  void realRendererEscapesLiteralMarkdownAndChoosesSafeCodeFences() {
    String literal = "*字面* [不是链接](x) <script>&";
    String code = "第一行\n```\n~~~\n最后一行\n";
    EditorNode paragraph = new ParagraphNode("literal", List.of(new TextNode(literal, null)));
    EditorNode codeBlock =
        TiptapNodes.node(
            "codeBlock",
            Map.of("blockId", "code", "language", "java"),
            null,
            List.of(new TextNode(code, null)),
            null);
    DocumentContent original = new DocumentContent(4, new DocNode(List.of(paragraph, codeBlock)));

    MarkdownExportResult rendered = codec.render(original);
    MarkdownImportResult reopened = codec.parse(rendered.markdown());
    assertThat(rendered.warnings()).isEmpty();
    assertThat(reopened.warnings()).isEmpty();
    assertThat(reopened.content().editor().content().getFirst().content().getFirst().text())
        .isEqualTo(literal);
    EditorNode restoredCode =
        flattened(reopened.content().editor()).stream()
            .filter(node -> node.type().equals(EditorNodeType.CODE_BLOCK))
            .findFirst()
            .orElseThrow();
    assertThat(restoredCode.content().getFirst().text()).isEqualTo(code);
    assertThat(attribute(restoredCode, "language")).isEqualTo("java");
  }

  @Test
  void unsupportedHtmlImagesUnsafeLinksAndFenceInfoRemainInspectableTextWithFixedWarnings() {
    String input =
        "<script>secret-marker</script>\n\n"
            + "![图片](https://example.invalid/image.png \"说明\")\n\n"
            + "[风险](javascript:alert%281%29)\n\n"
            + "```java highlight=1\ncode\n```\n";
    MarkdownImportResult imported = codec.parse(input);
    assertThat(imported.warnings())
        .extracting(MarkdownWarning::code)
        .containsExactlyInAnyOrder(
            "html_as_text", "image_as_text", "unsafe_link", "fence_info_as_text");
    assertThat(imported.warnings())
        .allSatisfy(
            warning -> {
              assertThat(warning.desc()).isNotBlank();
              assertThat(warning.desc())
                  .doesNotContain("secret-marker", "javascript", "example.invalid");
            });
    assertThat(imported.content().plainText())
        .contains(
            "<script>secret-marker</script>",
            "![图片](https://example.invalid/image.png \"说明\")",
            "风险",
            "java highlight=1",
            "code");
    assertThat(flattened(imported.content().editor()))
        .noneMatch(node -> node.styles().stream().anyMatch(mark -> mark.type().equals("link")));
    MarkdownImportResult safeRoundTrip = codec.parse(codec.render(imported.content()).markdown());
    assertThat(safeRoundTrip.warnings()).isEmpty();
    assertThat(safeRoundTrip.content().plainText()).isEqualTo(imported.content().plainText());
  }

  @Test
  void importsEmptyInputAsOneEmptyParagraphAndKeepsWarningsBounded() {
    MarkdownImportResult empty = codec.parse("");
    assertThat(empty.content().schemaVersion()).isEqualTo(4);
    assertThat(empty.content().editor().content()).hasSize(1);
    assertThat(empty.content().editor().content().getFirst().type())
        .isEqualTo(EditorNodeType.PARAGRAPH);
    assertThat(empty.content().editor().content().getFirst().content()).isEmpty();
    assertThat(empty.warnings()).isEmpty();
    assertThat(
            codec
                .parse(
                    "<b>x</b> <i>y</i> ![a](https://example.invalid/a)"
                        + " ![b](https://example.invalid/b)")
                .warnings())
        .extracting(MarkdownWarning::code)
        .containsExactlyInAnyOrder("html_as_text", "image_as_text");
  }

  @Test
  void rejectsInvalidUnicodeAndOversizeInputBeforeConversion() {
    assertError(() -> codec.parse(null));
    assertError(() -> codec.parse("bad" + (char) 0));
    assertError(() -> codec.parse(String.valueOf((char) 0xD800)));
    assertError(() -> codec.parse("a".repeat(262_145)));
    assertThat(codec.parse("a".repeat(262_144)).content().plainText()).hasSize(262_144);
  }

  @Test
  void rejectsExcessiveNestingAndNodeCountWithBusinessErrors() {
    assertError(() -> codec.parse("> ".repeat(70) + "too deep"));
    assertError(() -> codec.parse("paragraph\n\n".repeat(25_001)));
    assertTimeoutPreemptively(
        Duration.ofSeconds(5),
        () -> {
          assertError(() -> codec.parse("*a ".repeat(2_000) + "x" + " b*".repeat(2_000)));
          assertError(
              () ->
                  codec.parse(
                      "![".repeat(2_000) + "x" + "](https://example.invalid/a)".repeat(2_000)));
        });
  }

  @Test
  void exportLossIsReportedForUnrepresentableLayoutAndInlineFormatting() {
    EditorNode empty = new ParagraphNode("empty", List.of());
    EditorNode ordinary = new ParagraphNode("ordinary", List.of(new TextNode("普通文字", null)));
    EditorNode code =
        TiptapNodes.node(
            "codeBlock",
            Map.of("blockId", "no-final-newline", "language", "text"),
            null,
            List.of(new TextNode("没有末尾换行", null)),
            null);
    EditorNode inlineCode =
        new ParagraphNode(
            "inline-code",
            List.of(new TextNode("code\nline", List.of(new EditorMark("code", null)))));
    EditorNode styled =
        new ParagraphNode(
            "format",
            List.of(
                new TextNode(
                    " 首尾空白 ",
                    List.of(
                        new EditorMark("bold", null),
                        new EditorMark("italic", null),
                        new EditorMark("strike", null)))));
    List<List<EditorNode>> cases =
        List.of(List.of(empty, ordinary), List.of(code), List.of(inlineCode), List.of(styled));
    List<String> preserved = List.of("普通文字", "没有末尾换行", "code line", "首尾空白");
    for (int index = 0; index < cases.size(); index++) {
      DocumentContent original = new DocumentContent(4, new DocNode(cases.get(index)));
      MarkdownExportResult exported = codec.render(original);
      assertThat(exported.warnings())
          .as("loss case %s", index)
          .extracting(MarkdownWarning::code)
          .contains("lossy_format");
      assertThat(exported.warnings())
          .allSatisfy(
              warning -> assertThat(warning.desc()).doesNotContain("没有末尾换行", "首尾空白", "code"));
      assertThat(codec.parse(exported.markdown()).content().plainText())
          .contains(preserved.get(index));
    }
  }

  @Test
  void adjacentAndOverlappingMarkRunsKeepEveryCharacterAndItsStyles() {
    List<List<EditorNode>> cases =
        List.of(
            List.of(
                new TextNode("a", List.of(new EditorMark("bold", null))),
                new TextNode("b", List.of(new EditorMark("bold", null)))),
            List.of(
                new TextNode("a", List.of(new EditorMark("code", null))),
                new TextNode("b", List.of(new EditorMark("code", null)))),
            List.of(
                new TextNode(
                    "a", List.of(new EditorMark("bold", null), new EditorMark("italic", null))),
                new TextNode(
                    "b", List.of(new EditorMark("italic", null), new EditorMark("bold", null)))),
            List.of(
                new TextNode("a", List.of(new EditorMark("bold", null))),
                new TextNode(
                    "b", List.of(new EditorMark("bold", null), new EditorMark("italic", null))),
                new TextNode("c", List.of(new EditorMark("bold", null)))));
    for (int index = 0; index < cases.size(); index++) {
      List<EditorNode> originalTexts = cases.get(index);
      EditorNode paragraph = new ParagraphNode("runs", originalTexts);
      DocumentContent original = new DocumentContent(4, new DocNode(List.of(paragraph)));

      MarkdownExportResult exported = codec.render(original);
      MarkdownImportResult reopened = codec.parse(exported.markdown());
      assertThat(exported.warnings()).as("mark run case %s", index).isEmpty();
      assertThat(reopened.content().plainText())
          .as("mark run case %s", index)
          .isEqualTo(original.plainText());
      List<Set<String>> expectedStyles =
          originalTexts.stream()
              .flatMap(
                  node ->
                      node.text()
                          .chars()
                          .mapToObj(
                              character ->
                                  Set.copyOf(
                                      node.styles().stream().map(EditorMark::type).toList())))
              .toList();
      List<Set<String>> actualStyles =
          flattened(reopened.content().editor()).stream()
              .filter(node -> node.type().equals(EditorNodeType.TEXT))
              .flatMap(
                  node ->
                      node.text()
                          .chars()
                          .mapToObj(
                              character ->
                                  Set.copyOf(
                                      node.styles().stream().map(EditorMark::type).toList())))
              .toList();
      assertThat(actualStyles).as("mark run case %s", index).isEqualTo(expectedStyles);
    }
  }

  @Test
  void assetBlocksRoundTripCaptionsAndPreserveNestedPositionsWithoutResolvingOwnership() {
    String imageId = "11111111-1111-4111-8111-111111111111";
    String fileId = "22222222-2222-4222-8222-222222222222";
    MarkdownImportResult imported =
        parseOwned(
            "![图 \\[一\\] *说明*](asset:"
                + imageId
                + ")\n\n"
                + "> [文件 \\[一\\] `code`](asset:"
                + fileId
                + ")\n\n"
                + "- ![列表图片](asset:"
                + imageId
                + ")\n");
    assertThat(imported.content().schemaVersion()).isEqualTo(4);
    assertThat(imported.warnings()).isEmpty();
    List<EditorNode> assets =
        flattened(imported.content().editor()).stream()
            .filter(
                node ->
                    node.type().equals(EditorNodeType.ASSET_IMAGE)
                        || node.type().equals(EditorNodeType.ATTACHMENT))
            .toList();
    assertThat(assets)
        .extracting(EditorNode::type)
        .containsExactly(
            EditorNodeType.ASSET_IMAGE, EditorNodeType.ATTACHMENT, EditorNodeType.ASSET_IMAGE);
    assertThat(assets)
        .extracting(node -> attribute(node, "assetId"))
        .containsExactly(imageId, fileId, imageId);
    assertThat(assets)
        .extracting(node -> attribute(node, "alt"))
        .containsExactly("图 [一] 说明", "文件 [一] code", "列表图片");
    MarkdownExportResult exported = codec.render(imported.content());
    MarkdownImportResult reopened = parseOwned(exported.markdown());
    assertThat(exported.warnings()).isEmpty();
    assertThat(reopened.warnings()).isEmpty();
    assertThat(structure(reopened.content().editor()))
        .isEqualTo(structure(imported.content().editor()));
    assertThat(exported.markdown()).contains("asset:" + imageId, "asset:" + fileId);

    EditorNode unnamedFile =
        TiptapNodes.node(
            "attachment",
            Map.of(
                "blockId", "unnamed-file",
                "assetId", fileId,
                "filename", "manual.pdf",
                "mimeType", "application/pdf",
                "size", 3L),
            null,
            null,
            null);
    MarkdownImportResult defaultCaption =
        parseOwned(
            codec.render(new DocumentContent(4, new DocNode(List.of(unnamedFile)))).markdown());
    assertThat(attribute(defaultCaption.content().editor().content().getFirst(), "alt"))
        .isEqualTo("manual.pdf");
  }

  @Test
  void misplacedOrInvalidAssetSyntaxRemainsOriginalMarkdownWithOneFixedWarning() {
    String uri = "asset:11111111-1111-4111-8111-111111111111";
    List<String> inputs =
        List.of(
            "前 ![图片](" + uri + ") 后",
            "前 [文件](" + uri + ") 后",
            "# ![图片](" + uri + ")",
            "![图片](asset:not-a-uuid)",
            "[文件](asset:not-a-uuid)");
    for (String input : inputs) {
      MarkdownImportResult imported = codec.parse(input);
      assertThat(flattened(imported.content().editor()))
          .noneMatch(
              node ->
                  node.type().equals(EditorNodeType.ASSET_IMAGE)
                      || node.type().equals(EditorNodeType.ATTACHMENT));
      assertThat(imported.content().plainText())
          .contains(input.startsWith("# ") ? input.substring(2) : input);
      assertThat(imported.warnings())
          .extracting(MarkdownWarning::code)
          .containsExactly("asset_position_as_text");
      assertThat(imported.warnings().getFirst().desc())
          .doesNotContain(uri, "not-a-uuid", "字".repeat(20));
    }
  }

  @Test
  void externalImageAndAssetPreviewNeverRequestRemoteBytes() throws Exception {
    AtomicInteger requests = new AtomicInteger();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/private.png",
        exchange -> {
          requests.incrementAndGet();
          exchange.sendResponseHeaders(500, -1);
          exchange.close();
        });
    server.start();
    try {
      String image = "![外部](http://127.0.0.1:" + server.getAddress().getPort() + "/private.png)";
      MarkdownImportResult imported =
          parseOwned(image + "\n\n" + "![私有](asset:11111111-1111-4111-8111-111111111111)");
      assertThat(imported.content().plainText()).contains(image, "私有");
      assertThat(imported.warnings())
          .extracting(MarkdownWarning::code)
          .containsExactly("image_as_text");
      assertThat(requests.get()).isZero();
    } finally {
      server.stop(0);
    }
  }

  private String richMarkdown() {
    return "# 标题 **粗体** *斜体* ~~删除~~ [站点](https://example.com/path?q=1 \"链接标题\")\n\n"
        + "> 引用\n>\n> 3. 第一项\n>    - 嵌套 `code`\n> 4. 第二项\n\n"
        + "两空格换行  \n第二行\n\n~~~java\nString value = \"`\";\n~~~\n\n---\n";
  }

  private List<EditorNode> flattened(EditorNode root) {
    List<EditorNode> result = new ArrayList<>();
    result.add(root);
    for (EditorNode child : root.children()) {
      result.addAll(flattened(child));
    }
    return result;
  }

  private String structure(EditorNode node) {
    Map<String, Object> attrs =
        new LinkedHashMap<>(
            TiptapNodes.attributes(node) == null ? Map.of() : TiptapNodes.attributes(node));
    attrs.remove("blockId");
    return node.type().getCode()
        + attrs
        + node.text()
        + new HashSet<>(node.styles())
        + node.children().stream().map(this::structure).toList();
  }

  private MarkdownImportResult parseOwned(String source) {
    MarkdownImportPlan plan = codec.prepare(source);
    return plan.resolve(
        plan.assetIds().stream()
            .map(
                id ->
                    new AssetView(
                        id,
                        id + ".png",
                        "image/png",
                        3,
                        "a".repeat(64),
                        Instant.parse("2026-11-07T00:00:00Z")))
            .toList());
  }

  private void assertError(ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  private static Object attribute(EditorNode node, String name) {
    Map<String, Object> attributes = TiptapNodes.attributes(node);
    return attributes == null ? null : attributes.get(name);
  }
}
