package com.donts.backend.agent.application.content;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.content.dto.DocumentEditSummary;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;
import org.junit.jupiter.api.Test;

class DocumentEditSummaryTest {
  private final EditorNode start = paragraph("a", "开始");
  private final EditorNode end = paragraph("c", "结束");

  @Test
  void deletedParagraphIsTheOnlyExcerptAndUnchangedSuffixDoesNotMoveIntoTheDiff() {
    var original = List.of(start, paragraph("b", "旧流程"), end);
    var saved = List.of(start, end);
    var deleted = DocumentEditSummary.verified(edit(original, saved, "原题"), receipt().build());
    assertThat(deleted.titleChanged()).isFalse();
    assertThat(deleted.unchangedPrefixBlocks()).isOne();
    assertThat(deleted.unchangedSuffixBlocks()).isOne();
    assertThat(deleted.before().blocks())
        .containsExactly(new DocumentEditSummary.Block("paragraph", "旧流程", false));
    assertThat(deleted.after().blocks()).isEmpty();
    var appended = DocumentEditSummary.verified(edit(saved, original, "原题"), receipt().build());
    assertThat(appended.before().blockCount()).isZero();
    assertThat(appended.after()).isEqualTo(deleted.before());
  }

  @Test
  void titleOnlyHasNoBodyAndChangingABlockIdentityIsNotUnchangedText() {
    var nodes = List.of(start, end);
    var renamed = DocumentEditSummary.verified(edit(nodes, nodes, "新题"), receipt().build());
    assertThat(renamed.titleChanged()).isTrue();
    assertThat(renamed.title()).isEqualTo("新题");
    assertThat(renamed.unchangedPrefixBlocks()).isEqualTo(2);
    assertThat(renamed.unchangedSuffixBlocks()).isZero();
    assertThat(renamed.before().blocks()).isEmpty();
    assertThat(renamed.after().blocks()).isEmpty();
    var replaced =
        DocumentEditSummary.verified(
            edit(nodes, List.of(start, paragraph("d", "结束")), "原题"), receipt().build());
    assertThat(replaced.unchangedPrefixBlocks()).isOne();
    assertThat(replaced.after().blockCount()).isOne();
  }

  @Test
  void marksBothLevelsOfTruncationAndKeepsCompleteUnicodeCharacters() {
    var added =
        List.of(
            start,
            paragraph("b", "😀".repeat(161)),
            paragraph("d", "二"),
            paragraph("e", "三"),
            paragraph("f", "四"));
    var summary =
        DocumentEditSummary.verified(edit(List.of(start), added, "原题"), receipt().build());
    assertThat(summary.after().truncated()).isTrue();
    assertThat(summary.after().blockCount()).isEqualTo(4);
    assertThat(summary.after().blocks()).hasSize(3);
    var first = summary.after().blocks().getFirst();
    assertThat(first.truncated()).isTrue();
    assertThat(first.text()).isEqualTo("😀".repeat(160));
  }

  @Test
  void cannotUseUnrelatedOrUnverifiedCandidatesAsEvidence() {
    var prepared = edit(List.of(start), List.of(start, end), "原题");
    for (var other :
        List.of(
            receipt().action("document_create"),
            receipt().operationId("different"),
            receipt().revision(3),
            receipt().targetId("other"),
            receipt().resultHash("other"),
            receipt().resultHash(null))) {
      assertThat(DocumentEditSummary.verified(prepared, other.build())).isNull();
    }
  }

  private static OperationReceipt.OperationReceiptBuilder receipt() {
    return OperationReceipt.builder()
        .targetId("doc")
        .operationId("op")
        .revision(2)
        .resultHash("hash")
        .changedBlockIds(List.of())
        .action("document_edit");
  }

  private static KnowledgeEditApi.PreparedEdit edit(
      List<EditorNode> left, List<EditorNode> right, String title) {
    var original =
        KnowledgeApi.DocumentSnapshot.builder()
            .id("doc")
            .revision(1)
            .title("原题")
            .content(new DocumentContent(4, new DocNode(left)))
            .tags(List.of())
            .build();
    var candidate =
        new KnowledgeEditApi.ProposedDocument(title, new DocumentContent(4, new DocNode(right)));
    var preview =
        ContentEditPreview.builder()
            .documentId("doc")
            .baseRevision(1)
            .operationId("op")
            .resultHash("hash")
            .title(title)
            .changedBlockIds(List.of())
            .warnings(List.of())
            .build();
    return new KnowledgeEditApi.PreparedEdit(original, candidate, preview);
  }

  private static EditorNode paragraph(String id, String text) {
    return new ParagraphNode(id, List.of(new TextNode(text, null)));
  }
}
