package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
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
  void approvedLargeEditSuppliesBoundedEvidenceWithoutLosingItsAuthoritativeReceipt() {
    var tasks = mock(TaskStore.class);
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
    var row = new TaskRow();
    row.setId("task");
    row.setProposalsJson(JsonUtils.toJson(List.of(proposal)));
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(new ConversationSnapshot(null, List.of(row.view()), 1));
    when(store.body("owner", "proposal"))
        .thenReturn(JsonUtils.toJson(new EditProposalContent(plan, prepared)));
    var service =
        new ApprovalService(
            store,
            mock(ExternalActionStore.class),
            mock(KnowledgeEditApi.class),
            mock(KnowledgeApi.class),
            tasks,
            mock(ObjectProvider.class));
    var lease =
        ExecutionLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("session")
            .fencing(1)
            .goal("修改正文")
            .goalRevision(1)
            .modelId("model")
            .modelVersion("v1")
            .history(HistoryWindow.freeze(List.of()))
            .kind(TaskKind.AGENT)
            .previousOutput("")
            .build();
    assertThat(JsonUtils.toJson(prepared).length()).isGreaterThan(48000);

    var evidence =
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> service.evidence(lease));
    assertThat(JsonUtils.toJson(evidence))
        .hasSizeLessThan(48001)
        .contains(block, "limitations", "proposal");
    assertThat(
            tasks
                .snapshot("owner", "conversation")
                .tasks()
                .getFirst()
                .proposals()
                .getFirst()
                .receipt())
        .isEqualTo(receipt);
  }
}
