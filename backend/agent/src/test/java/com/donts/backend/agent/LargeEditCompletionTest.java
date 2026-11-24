package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class LargeEditCompletionTest {
  @Test
  @SuppressWarnings("unchecked")
  void approvedLargeEditSuppliesBoundedEvidenceWithoutLosingItsAuthoritativeReceipt() {
    var store = mock(ApprovalStore.class);
    String block = UUID.randomUUID().toString();
    String text = "a".repeat(60000);
    var content =
        JsonUtils.fromJson(
            "{\"schemaVersion\":4,\"editor\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\""
                + block
                + "\"},\"content\":[{\"type\":\"text\",\"text\":\""
                + text
                + "\"}]}]}}",
            DocumentContent.class);
    var plan =
        new ContentEditPlan(
            "operation", 1, "修改后", List.of(new ContentEditOperation.Text(block, "a", "b", 60000)));
    var prepared =
        new KnowledgeEditApi.PreparedEdit(
            KnowledgeApi.DocumentSnapshot.builder()
                .id("document")
                .title("修改前")
                .content(content)
                .revision(1)
                .updatedAt(Instant.now())
                .tags(List.of())
                .build(),
            new KnowledgeEditApi.ProposedDocument("修改后", content),
            ContentEditPreview.builder()
                .documentId("document")
                .baseRevision(1)
                .operationId("operation")
                .digest("digest")
                .resultHash("hash")
                .title("修改后")
                .changedBlockIds(List.of(block))
                .changedBlockCount(1)
                .truncated(false)
                .warnings(List.of())
                .build());
    var receipt =
        OperationReceipt.builder()
            .action("document_edit")
            .targetId("document")
            .operationId("operation")
            .revision(2)
            .resultHash("hash")
            .changedBlockIds(List.of(block))
            .build();
    var proposal =
        ProposalSummary.builder()
            .id("proposal")
            .taskId("task")
            .kind("document_edit")
            .targetId("document")
            .baseRevision(1)
            .goalRevision(1)
            .summary("修改正文")
            .digest("digest")
            .status("applied")
            .expiresAt(Instant.now())
            .receipt(receipt)
            .build();
    var editContent = new EditProposalContent(plan, prepared);
    when(store.listForTask("owner", "task")).thenReturn(List.of(proposal));
    when(store.readContent("owner", "proposal"))
        .thenReturn(new DocumentEditContent("document", editContent));
    when(store.body("owner", "proposal")).thenReturn(JsonUtils.toJson(editContent));
    var service =
        new ApprovalService(
            store,
            mock(ProposalDecisions.class),
            mock(ExternalActionStore.class),
            mock(KnowledgeApi.class),
            mock(CaptureAgentApi.class),
            mock(TaskFence.class),
            mock(ObjectProvider.class));
    var lease =
        RunLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("session")
            .fencing(1)
            .goalRevision(1)
            .build();
    assertThat(JsonUtils.toJson(prepared).length()).isGreaterThan(48000);

    var evidence =
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> service.evidence(lease));
    assertThat(JsonUtils.toJson(evidence))
        .hasSizeLessThan(48001)
        .contains(block, "limitations", "proposal");
    assertThat(store.listForTask("owner", "task").getFirst().receipt()).isEqualTo(receipt);
  }
}
