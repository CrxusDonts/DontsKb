package com.donts.backend.knowledge.content;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;

class ContentBoundaryTest {
  @Test
  void requiresNativeDocumentRootAndRejectsUnknownVersions() {
    EditorNode nativeRoot = root(List.of(paragraph("native", "正文")));
    for (int version : List.of(1, 2, 3, 5)) {
      assertInvalid(() -> new DocumentContent(version, nativeRoot));
    }
    assertInvalid(() -> new DocumentContent(4, null));
    assertInvalid(() -> EditorContent.validate(paragraph("not-root", "正文")));
  }

  @Test
  void rejectsDuplicateBlockIdsAcrossSeparateNativeBranches() {
    EditorNode first = paragraph("same", "第一段");
    EditorNode second =
        block(EditorNodeType.BLOCKQUOTE, "quote", List.of(paragraph("same", "第二段")));
    assertInvalid(() -> nativeContent(List.of(first, second)));
  }

  @Test
  void enforcesNativeDepthAt64FromTheDocumentRoot() {
    EditorNode nested = paragraph("bottom", "深度边界");
    for (int depth = 0; depth < 62; depth++) {
      nested = block(EditorNodeType.BLOCKQUOTE, "quote-" + depth, List.of(nested));
    }
    EditorNode maximum = nested;
    assertThat(nativeContent(List.of(maximum)).plainText()).isEqualTo("深度边界");
    assertInvalid(
        () ->
            nativeContent(
                List.of(block(EditorNodeType.BLOCKQUOTE, "over-depth", List.of(maximum)))));
  }

  @Test
  void enforcesNativeNodeBudgetInclusively() {
    List<EditorNode> paragraphs = new ArrayList<>();
    for (int index = 0; index < EditorContent.MAX_NODES - 1; index++) {
      paragraphs.add(paragraph("p-" + index, null));
    }
    assertThat(nativeContent(paragraphs).editor().children()).hasSize(49_999);
    paragraphs.add(paragraph("extra", null));
    assertInvalid(() -> nativeContent(paragraphs));
  }

  @Test
  void countsAttributeStringsWithTextInOneNativeUtf16Budget() {
    EditorNode attachment = attachment("file", new UUID(0, 1).toString(), "😀.txt", "说明");
    int metadataLength = "😀.txt".length() + "说明".length();
    EditorNode maximum =
        paragraph("text", "x".repeat(EditorContent.MAX_TEXT_LENGTH - metadataLength));
    assertThat(nativeContent(List.of(maximum, attachment)).plainText()).endsWith("\n😀.txt");
    EditorNode over =
        paragraph("text", "x".repeat(EditorContent.MAX_TEXT_LENGTH - metadataLength + 1));
    assertInvalid(() -> nativeContent(List.of(over, attachment)));
  }

  @Test
  void countsLinkTitlesWithTextInOneNativeUtf16Budget() {
    EditorMark link =
        new EditorMark("link", Map.of("href", "https://example.com", "title", "说明😀"));
    EditorNode maximum =
        TiptapNodes.node(
            EditorNodeType.TEXT,
            null,
            "x".repeat(EditorContent.MAX_TEXT_LENGTH - 4),
            null,
            List.of(link));
    assertThat(
            nativeContent(List.of(block(EditorNodeType.PARAGRAPH, "maximum", List.of(maximum))))
                .plainText())
        .hasSize(EditorContent.MAX_TEXT_LENGTH - 4);
    EditorNode over =
        TiptapNodes.node(
            EditorNodeType.TEXT,
            null,
            "x".repeat(EditorContent.MAX_TEXT_LENGTH - 3),
            null,
            List.of(link));
    assertInvalid(
        () -> nativeContent(List.of(block(EditorNodeType.PARAGRAPH, "over", List.of(over)))));
  }

  @Test
  void keepsTechnicalMarkAttributesOutsideNativeTextBudget() {
    Map<String, Object> linkAttributes = new LinkedHashMap<>();
    linkAttributes.put("href", "https://example.com/path");
    linkAttributes.put("target", "_blank");
    linkAttributes.put("rel", "noopener noreferrer");
    linkAttributes.put("class", "external-link");
    linkAttributes.put("title", null);
    EditorNode maximum =
        TiptapNodes.node(
            EditorNodeType.TEXT,
            null,
            "x".repeat(EditorContent.MAX_TEXT_LENGTH),
            null,
            List.of(
                new EditorMark("link", linkAttributes),
                new EditorMark("textColor", Map.of("color", "#66645f"))));
    assertThat(
            nativeContent(List.of(block(EditorNodeType.PARAGRAPH, "maximum", List.of(maximum))))
                .plainText())
        .hasSize(EditorContent.MAX_TEXT_LENGTH);
  }

  @Test
  void preservesNativeResourceOrderAndAllows100UniqueAssetsWithRepeatedUses() {
    List<EditorNode> blocks = new ArrayList<>();
    for (int index = 1; index <= 100; index++) {
      blocks.add(attachment("file-" + index, new UUID(0, index).toString(), "file.txt", null));
    }
    String firstId = new UUID(0, 1).toString();
    EditorNode image =
        TiptapNodes.node(
            EditorNodeType.ASSET_IMAGE,
            Map.of(
                "blockId",
                "image",
                "assetId",
                firstId,
                "filename",
                "image.png",
                "mimeType",
                "image/png",
                "size",
                12),
            null,
            null,
            null);
    blocks.add(image);
    DocumentContent content = nativeContent(blocks);
    assertThat(content.nativeAssetReferences()).hasSize(101);
    assertThat(content.nativeAssetReferences().getFirst())
        .isEqualTo(
            new EditorAssetReference(
                firstId, "file-1", EditorAssetUsage.ATTACHMENT, "file.txt", "text/plain", 12L));
    assertThat(content.nativeAssetReferences().getLast().usage()).isEqualTo(EditorAssetUsage.IMAGE);
    assertThat(content.assetReferences()).hasSize(100);
    assertThat(content.assetReferences().getFirst())
        .isEqualTo(new ContentAssetReference(firstId, true));
    assertThatThrownBy(() -> content.nativeAssetReferences().clear())
        .isInstanceOf(UnsupportedOperationException.class);
    blocks.add(attachment("extra", new UUID(0, 101).toString(), "file.txt", null));
    assertInvalid(() -> nativeContent(blocks));
  }

  @Test
  void rejectsColumnsNestedThroughAnInterveningBlockContainer() {
    EditorNode inner =
        columns("inner", paragraph("inner-left-text", "左"), paragraph("inner-right-text", "右"));
    EditorNode quote = block(EditorNodeType.BLOCKQUOTE, "quote", List.of(inner));
    EditorNode outer = columns("outer", quote, paragraph("outer-right-text", "末尾"));
    assertInvalid(() -> nativeContent(List.of(outer)));
    assertThat(nativeContent(List.of(inner)).plainText()).isEqualTo("左\n右");
  }

  @Test
  void nativeLinkMarksAllowSafeTargetsAndProjectOnlyVisibleText() {
    for (String href :
        List.of(
            "https://example.com/a?q=1#part",
            "HTTP://example.com:8080/path",
            "mailto:writer@example.com?subject=Hello",
            "/documents/12345678-1234-1234-1234-123456789abc",
            "/documents/12345678-1234-1234-1234-123456789abc?block=paragraph-1")) {
      EditorNode linked =
          TiptapNodes.node(
              EditorNodeType.TEXT,
              null,
              "链接文字",
              null,
              List.of(new EditorMark("link", Map.of("href", href, "title", "说明"))));
      DocumentContent content =
          nativeContent(List.of(block(EditorNodeType.PARAGRAPH, "link", List.of(linked))));
      assertThat(content.plainText()).as(href).isEqualTo("链接文字");
    }
  }

  @Test
  void nativeLinkMarksRejectExecutableCredentialMalformedAndOversizedTargets() {
    String prefix = "https://example.com/";
    String maximumHref = prefix + "a".repeat(2048 - prefix.length());
    new EditorMark("link", Map.of("href", maximumHref));
    for (String href :
        List.of(
            "javascript:alert(1)",
            "data:text/html,test",
            "file:///tmp/test",
            "https://user:password@example.com/private",
            "//example.com/path",
            "/other/path",
            "/documents/1-1-1-1-1",
            "/documents/12345678-1234-1234-1234-123456789abc/extra",
            "https:relative",
            "mailto:writer@example.com?body=%0d%0aBcc:other@example.com",
            maximumHref + "a",
            prefix + "path\u2003space",
            prefix + "path\u0085control")) {
      assertInvalid(() -> new EditorMark("link", Map.of("href", href)));
    }
  }

  private static EditorNode columns(String id, EditorNode left, EditorNode right) {
    return TiptapNodes.node(
        EditorNodeType.COLUMNS,
        Map.of("blockId", id, "ratios", List.of(50, 50)),
        null,
        List.of(
            block(EditorNodeType.COLUMN, id + "-left", List.of(left)),
            block(EditorNodeType.COLUMN, id + "-right", List.of(right))),
        null);
  }

  private static EditorNode attachment(
      String blockId, String assetId, String filename, String alt) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put("blockId", blockId);
    attrs.put("assetId", assetId);
    attrs.put("filename", filename);
    attrs.put("mimeType", "text/plain");
    attrs.put("size", 12);
    if (alt != null) {
      attrs.put("alt", alt);
    }
    return TiptapNodes.node(EditorNodeType.ATTACHMENT, attrs, null, null, null);
  }

  private static DocumentContent nativeContent(List<EditorNode> blocks) {
    return new DocumentContent(4, root(blocks));
  }

  private static EditorNode root(List<EditorNode> blocks) {
    return TiptapNodes.node(EditorNodeType.DOC, null, null, blocks, null);
  }

  private static EditorNode paragraph(String id, String text) {
    List<EditorNode> children =
        text == null
            ? List.of()
            : List.of(TiptapNodes.node(EditorNodeType.TEXT, null, text, null, null));
    return block(EditorNodeType.PARAGRAPH, id, children);
  }

  private static EditorNode block(EditorNodeType type, String id, List<EditorNode> children) {
    return TiptapNodes.node(type, Map.of("blockId", id), null, children, null);
  }

  private static void assertInvalid(ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }
}
