package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.dto.CandidatePayload;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class CandidateVerificationToolTest {
  @Test
  void summaryReturnsFrozenEditEvidenceIncludingDeletedBlock() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var view =
        fixture.candidates.prepareV2(
            fixture.lease, "first", DocumentCandidateTest.command(60, 40, null, null));
    String removed = "00000000-0000-4000-8000-000000000003";
    String unchanged = "00000000-0000-4000-8000-000000000001";
    var same = new ParagraphNode(unchanged, List.of(new TextNode("保留", null)));
    var gone = new ParagraphNode(removed, List.of(new TextNode("删除", null)));
    var before = new DocumentContent(4, new DocNode(List.of(same, gone)));
    var after = new DocumentContent(4, new DocNode(List.of(same)));
    var source =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(unchanged)
            .title("原题")
            .content(before)
            .revision(7)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .build();
    var preview =
        ContentEditPreview.builder()
            .documentId(unchanged)
            .baseRevision(7)
            .operationId(removed)
            .digest("digest")
            .resultHash("hash")
            .title("候选")
            .changedBlockIds(List.of(removed))
            .changedBlockCount(1)
            .truncated(false)
            .warnings(List.of())
            .build();
    var prepared =
        new KnowledgeEditApi.PreparedEdit(
            source, new KnowledgeEditApi.ProposedDocument("候选", after), preview);
    var payload = new CandidatePayload(after, null, new EditProposalContent(null, prepared));
    var stored = fixture.store.data.get(view.candidateId());
    fixture.store.data.put(
        view.candidateId(), stored.toBuilder().payload(JsonUtils.toJson(payload)).build());
    var refs = mock(ModelReferences.class);
    var reference =
        ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId(view.candidateId())
            .version(1)
            .digest(DocumentCandidates.referenceDigest(view))
            .build();
    when(refs.resolve(fixture.lease, "opaque", "candidate")).thenReturn(reference);
    var old = mock(CandidateTools.class);
    when(old.readToolkit(any(), any())).thenReturn(new Toolkit());
    var tools =
        new CandidateToolsV2(
            old,
            fixture.candidates,
            refs,
            fixture.tasks,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
            ModelToolCallFixtures.memory());
    var input = Map.<String, Object>of("candidateRef", "opaque", "view", "summary");
    var use =
        ToolUseBlock.builder()
            .id("inspect")
            .name("inspect_document_candidate")
            .input(input)
            .build();
    var result =
        tools
            .toolkit(fixture.lease, () -> true)
            .getTool("inspect_document_candidate")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(result.getOutput().toString())
        .contains(removed, "removed", "删除", "\"complete\":true")
        .doesNotContain("candidate_content");
  }
}
