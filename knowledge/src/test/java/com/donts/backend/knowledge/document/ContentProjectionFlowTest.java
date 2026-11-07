package com.donts.backend.knowledge.document;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import com.donts.backend.knowledge.domain.reference.service.ContentProjection;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ContentProjectionFlowTest {
  @Test
  void projectsNativeInlineAndMarkedLinksUsingActualSourceBlockAndReadableExcerpt() {
    String target = "11111111-1111-4111-8111-111111111111";
    EditorNode first =
        TiptapNodes.node(
            EditorNodeType.PARAGRAPH,
            Map.of("blockId", "source-p"),
            null,
            List.of(
                TiptapNodes.node(EditorNodeType.TEXT, null, "上下文 ", null, null),
                TiptapNodes.node(
                    EditorNodeType.INTERNAL_LINK,
                    Map.of(
                        "targetDocumentId", target, "targetBlockId", "target-p", "label", "原子引用"),
                    null,
                    null,
                    null),
                TiptapNodes.node(
                    EditorNodeType.TEXT,
                    null,
                    " 标记引用",
                    null,
                    List.of(
                        new EditorMark(
                            "link", Map.of("href", "/documents/" + target + "?block=target-p"))))),
            null);
    DocumentContent body =
        new DocumentContent(
            4, TiptapNodes.node(EditorNodeType.DOC, null, null, List.of(first), null));
    assertThat(ContentProjection.links(body))
        .containsExactly(new DocumentLink("source-p", target, "target-p", "上下文 原子引用 标记引用"));
    assertThat(ContentProjection.blocks(body).getFirst().blockId()).isEqualTo("source-p");
    assertThat(ContentProjection.blocks(body).getFirst().text()).isEqualTo("上下文 原子引用 标记引用");
  }

  @Test
  void ignoresExternalLinksAndTruncatesExcerptAtUnicodeCodePointBoundary() {
    EditorNode text =
        TiptapNodes.node(
            EditorNodeType.TEXT,
            null,
            "😀".repeat(200),
            null,
            List.of(
                new EditorMark(
                    "link",
                    Map.of(
                        "href",
                        "https://example.com/documents/11111111-1111-4111-8111-111111111111"))));
    EditorNode paragraph =
        TiptapNodes.node(
            EditorNodeType.PARAGRAPH, Map.of("blockId", "emoji"), null, List.of(text), null);
    DocumentContent content =
        new DocumentContent(
            4, TiptapNodes.node(EditorNodeType.DOC, null, null, List.of(paragraph), null));

    EditorNode malformed =
        TiptapNodes.node(
            EditorNodeType.TEXT,
            null,
            "不能定位",
            null,
            List.of(
                new EditorMark(
                    "link",
                    Map.of("href", "/documents/11111111-1111-4111-8111-111111111111?block=%00"))));
    EditorNode malformedParagraph =
        TiptapNodes.node(
            EditorNodeType.PARAGRAPH,
            Map.of("blockId", "bad-target"),
            null,
            List.of(malformed),
            null);
    DocumentContent malformedContent =
        new DocumentContent(
            4, TiptapNodes.node(EditorNodeType.DOC, null, null, List.of(malformedParagraph), null));
    assertThat(ContentProjection.links(malformedContent)).isEmpty();
    assertThat(ContentProjection.links(content)).isEmpty();
    assertThat(ContentProjection.excerpt(ContentProjection.blocks(content).getFirst().text()))
        .isEqualTo("😀".repeat(180));
  }
}
