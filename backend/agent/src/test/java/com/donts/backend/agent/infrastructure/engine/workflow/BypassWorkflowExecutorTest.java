package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class BypassWorkflowExecutorTest {
  @Test
  void documentWorkflowExecutorAutoAppliesInBypassAndPausesInDefault() {
    RunLease lease = new RunLease("run-1", "task-1", "conv-1", "owner-1", "sess-1", 1L, 1L);
    TaskFence directFence =
        new TaskFence() {
          @Override
          public <T> T fenced(RunLease l, Supplier<T> action) {
            return action.get();
          }

          @Override
          public void assertActive(RunLease l) {}
        };
    DocumentWorkflow workflow = mock(DocumentWorkflow.class);
    when(workflow.type()).thenReturn(DocumentWorkflowInput.ORGANIZE_CAPTURE);
    String opId = java.util.UUID.randomUUID().toString();
    CreateProposalContent createContent = new CreateProposalContent(opId, "整理笔记", "正文");
    DocumentWorkflow.WorkflowDraft draft =
        DocumentWorkflow.WorkflowDraft.forCreate("prop-wf", createContent);
    DocumentWorkflowProgress progress = mock(DocumentWorkflowProgress.class);
    when(progress.get(lease, "review_workflow_draft", DocumentWorkflow.WorkflowDraft.class))
        .thenReturn(draft);
    DocumentWorkflowSource source =
        new DocumentWorkflowSource(
            DocumentWorkflowView.builder()
                .type(DocumentWorkflowInput.ORGANIZE_CAPTURE)
                .captureId("cap-1")
                .captureRevision(1L)
                .build(),
            "digest-wf",
            "note",
            null,
            "auto");
    PreparedProposalBody staged = new PreparedProposalBody("prop-wf", "digest-wf", null);
    ProposalSummary summary =
        ProposalSummary.builder()
            .id("prop-wf")
            .taskId(lease.taskId())
            .kind(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId(opId)
            .baseRevision(0L)
            .goalRevision(1L)
            .summary("整理笔记")
            .digest("digest-wf")
            .status(ProposalStatus.PENDING.getCode())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(new SessionReference("owner-1", "sess-1"))).thenReturn(true);
    ApprovalService approvalService = mock(ApprovalService.class);
    when(approvalService.stageWorkflowBody(eq(lease), eq("prop-wf"), any())).thenReturn(staged);
    when(approvalService.freezeWorkflow(eq(lease), eq(opId), any(), eq(staged)))
        .thenReturn(summary);

    DocumentWorkflowExecutor executor =
        new DocumentWorkflowExecutor(
            List.of(workflow),
            progress,
            approvalService,
            directFence,
            identity,
            AgentTracer.noop());

    CapabilitySnapshot bypassCaps =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(lease.taskId())
            .admissionGoalRevision(lease.goalRevision())
            .toolNames(Set.of())
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .approvalMode(ApprovalMode.BYPASS)
            .build();
    RunInput bypassInput =
        RunInput.builder()
            .lease(lease)
            .goal("整理")
            .workflow(source)
            .capabilities(bypassCaps)
            .build();

    when(approvalService.tryAutoApplyDocument(lease, "prop-wf"))
        .thenReturn(AutoApplyDocumentResult.APPLIED)
        .thenReturn(AutoApplyDocumentResult.CONFLICTED);

    EngineRunResult ok = executor.run(bypassInput, () -> true);
    assertThat(ok).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(((EngineRunResult.Completed) ok).candidateAnswer()).isEqualTo("文章已创建。");

    EngineRunResult conflicted = executor.run(bypassInput, () -> true);
    assertThat(conflicted).isInstanceOf(EngineRunResult.Failed.class);
    assertThat(((EngineRunResult.Failed) conflicted).blockerCode()).isEqualTo("revision_conflict");

    RunInput defaultInput =
        bypassInput.toBuilder()
            .capabilities(bypassCaps.toBuilder().approvalMode(ApprovalMode.DEFAULT).build())
            .build();
    EngineRunResult paused = executor.run(defaultInput, () -> true);
    assertThat(paused).isInstanceOf(EngineRunResult.PausedForDecision.class);
  }
}
