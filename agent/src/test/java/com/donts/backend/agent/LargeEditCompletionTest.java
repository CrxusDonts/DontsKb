package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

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
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;
import java.util.*;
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
            new KnowledgeApi.DocumentSnapshot(
                "document", "修改前", content, 1, Instant.now(), List.of()),
            new KnowledgeEditApi.ProposedDocument("修改后", content),
            new ContentEditPreview(
                "document",
                1,
                "operation",
                "digest",
                "hash",
                "修改后",
                List.of(block),
                1,
                false,
                List.of()));
    var receipt =
        new OperationReceipt("document_edit", "document", "operation", 2, "hash", List.of(block));
    var proposal =
        new ProposalSummary(
            "proposal",
            "task",
            "document_edit",
            "document",
            1,
            1,
            "修改正文",
            "digest",
            "applied",
            Instant.now(),
            receipt);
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
        new ExecutionLease(
            "run",
            "task",
            "conversation",
            "owner",
            "session",
            1,
            "修改正文",
            1,
            "model",
            "v1",
            HistoryWindow.freeze(List.of()),
            "edit",
            "");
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
