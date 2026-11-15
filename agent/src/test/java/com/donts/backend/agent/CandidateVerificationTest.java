package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.content.CandidateVerifications;
import com.donts.backend.agent.application.content.dto.CandidatePayload;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CandidateVerificationTest {
  private static final String UNCHANGED = "00000000-0000-4000-8000-000000000001";
  private static final String MODIFIED = "00000000-0000-4000-8000-000000000002";
  private static final String REMOVED = "00000000-0000-4000-8000-000000000003";
  private static final String ADDED = "00000000-0000-4000-8000-000000000004";

  @Test
  void frozenEditEvidenceIncludesOnlyActualChangedAndDeletedBlocks() {
    DocumentContent before =
        content(block(UNCHANGED, "保留"), block(MODIFIED, "旧内容"), block(REMOVED, "删除"));
    DocumentContent after =
        content(block(UNCHANGED, "保留"), block(MODIFIED, "新内容"), block(ADDED, "新增"));
    CandidatePayload payload = edit(before, after, List.of(MODIFIED, REMOVED, ADDED), 3, false);
    var result = CandidateVerifications.describe(payload);
    assertThat(result.complete()).isTrue();
    assertThat(result.before()).isEqualTo(before);
    assertThat(result.after()).isEqualTo(after);
    assertThat(result.changedBlocks())
        .extracting("blockId")
        .containsExactly(MODIFIED, REMOVED, ADDED);
    assertThat(result.changedBlocks())
        .extracting("change")
        .containsExactly("modified", "removed", "added");
    assertThat(result.beforeSummary().savedRevision()).isEqualTo(7);
    assertThat(result.afterSummary().savedRevision()).isNull();
    assertThat(result.beforeSummary().title()).isEqualTo("冻结原题");
    assertThat(result.afterSummary().title()).isEqualTo("候选标题");
    assertThat(result.omitted()).isEmpty();
  }

  @Test
  void largeBlocksKeepChangedTextExcerptsAndExplicitlyOmitFullContent() {
    DocumentContent before = content(block(MODIFIED, "长".repeat(9000) + "旧版本😀"));
    DocumentContent after = content(block(MODIFIED, "长".repeat(9000) + "新版本😀"));
    CandidatePayload payload = edit(before, after, List.of(MODIFIED), 1, false);
    var result = CandidateVerifications.describe(payload);
    assertThat(result.complete()).isFalse();
    assertThat(result.before()).isNull();
    assertThat(result.after()).isNull();
    assertThat(result.changedBlocks().getFirst().beforeText())
        .contains("旧版本😀")
        .doesNotContain("�");
    assertThat(result.changedBlocks().getFirst().afterText()).contains("新版本😀").doesNotContain("�");
    assertThat(result.omitted()).contains("before_content", "after_content");
    assertThat(
            result
                .changedBlocks()
                .getFirst()
                .beforeText()
                .codePointCount(0, result.changedBlocks().getFirst().beforeText().length()))
        .isLessThanOrEqualTo(160);
  }

  @Test
  void createKeepsTheOriginalSmallNativeAfterShapeAndRealNodeCounts() {
    DocumentContent after = content(block(MODIFIED, "内容😀"));
    CreateProposalContent create =
        new CreateProposalContent(UUID.randomUUID().toString(), "新页面", "内容", after);
    var result = CandidateVerifications.describe(new CandidatePayload(after, create, null));
    assertThat(result.complete()).isTrue();
    assertThat(result.after()).isEqualTo(after);
    assertThat(result.before()).isNull();
    assertThat(result.nodeCounts())
        .containsEntry("doc", 1)
        .containsEntry("paragraph", 1)
        .containsEntry("text", 1);
    assertThat(result.changedBlockCount()).isEqualTo(1);
  }

  @Test
  void boundedDetailsRetainTheAuthoritativeTotalAndOmission() {
    List<EditorNode> nodes = new ArrayList<>();
    List<String> ids = new ArrayList<>();
    for (int i = 0; i < 25; i++) {
      String id =
          UUID.nameUUIDFromBytes(("block-" + i).getBytes(java.nio.charset.StandardCharsets.UTF_8))
              .toString();
      ids.add(id);
      nodes.add(block(id, "新增" + i));
    }
    DocumentContent after = new DocumentContent(4, new DocNode(nodes));
    CandidatePayload payload = edit(content(block(UNCHANGED, "原文")), after, ids, 25, false);
    var result = CandidateVerifications.describe(payload);
    assertThat(result.changedBlocks()).hasSize(20);
    assertThat(result.changedBlockCount()).isEqualTo(25);
    assertThat(result.complete()).isFalse();
    assertThat(result.omitted()).contains("changed_blocks");
  }

  @Test
  void invalidCandidateWithoutContentDoesNotInventACompleteVerification() {
    var result = CandidateVerifications.describe(null);
    assertThat(result.complete()).isFalse();
    assertThat(result.changedBlocks()).isEmpty();
    assertThat(result.omitted()).contains("candidate_content");
  }

  private static CandidatePayload edit(
      DocumentContent before,
      DocumentContent after,
      List<String> ids,
      int count,
      boolean truncated) {
    KnowledgeApi.DocumentSnapshot source =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(UNCHANGED)
            .title("冻结原题")
            .content(before)
            .revision(7)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .build();
    ContentEditPreview preview =
        ContentEditPreview.builder()
            .documentId(UNCHANGED)
            .baseRevision(7)
            .operationId(UUID.randomUUID().toString())
            .digest("digest")
            .resultHash("hash")
            .title("候选标题")
            .changedBlockIds(ids)
            .changedBlockCount(count)
            .truncated(truncated)
            .warnings(List.of())
            .build();
    KnowledgeEditApi.ProposedDocument proposed =
        new KnowledgeEditApi.ProposedDocument("候选标题", after);
    KnowledgeEditApi.PreparedEdit prepared =
        new KnowledgeEditApi.PreparedEdit(source, proposed, preview);
    EditProposalContent edit = new EditProposalContent(null, prepared);
    return new CandidatePayload(after, null, edit);
  }

  private static ParagraphNode block(String id, String text) {
    return new ParagraphNode(id, List.of(new TextNode(text, null)));
  }

  private static DocumentContent content(EditorNode... nodes) {
    return new DocumentContent(4, new DocNode(List.of(nodes)));
  }
}
