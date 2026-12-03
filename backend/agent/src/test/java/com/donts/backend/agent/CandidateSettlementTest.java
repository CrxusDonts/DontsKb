package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactState;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.content.dto.CandidateState;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.port.TavilyResearchStore;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;

class CandidateSettlementTest {
  private static TaskDelivery delivery(
      DocumentCandidateStore candidates, DocumentArtifactStore artifacts, TaskFence fence) {
    var approvals = mock(ApprovalStore.class);
    when(approvals.listForTask(anyString(), anyString())).thenReturn(List.of());
    var outputs = mock(WorkspaceOutputStore.class);
    when(outputs.list(anyString(), anyString(), anyLong())).thenReturn(List.of());
    var tavily = mock(TavilyResearchStore.class);
    when(tavily.find(any())).thenReturn(Optional.empty());
    var materials = mock(TaskMaterialStore.class);
    when(materials.readMaterialIds(anyString(), anyString(), anyLong())).thenReturn(Set.of());
    return new TaskDelivery(
        mock(TaskStore.class), approvals, outputs, candidates, artifacts, tavily, materials, fence);
  }

  private static RunInput runInput(RunLease lease) {
    return RunInput.builder()
        .lease(lease)
        .goal("写两栏")
        .policy(CurrentEngineFixtures.policy(lease))
        .capabilities(CurrentEngineFixtures.snapshot(lease, false, false))
        .build();
  }

  @Test
  void verificationReadsTheExactFrozenVersionAndRejectsOtherScope() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var first =
        fixture.candidates.prepare(
            fixture.lease, "first-verification", DocumentCandidateTest.command(60, 40, null, null));
    var original = fixture.candidates.verification(fixture.lease, first.candidateId(), 1);
    fixture.candidates.prepare(
        fixture.lease,
        "second-verification",
        DocumentCandidateTest.command(50, 50, first.candidateId(), 1));
    assertThat(fixture.candidates.verification(fixture.lease, first.candidateId(), 1))
        .isEqualTo(original);
    assertThat(fixture.candidates.verification(fixture.lease, first.candidateId(), 2).after())
        .isNotEqualTo(original.after());
    assertThatThrownBy(
            () ->
                fixture.candidates.verification(
                    fixture.lease.toBuilder().ownerId("other").build(), first.candidateId(), 1))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                fixture.candidates.verification(
                    fixture.lease.toBuilder().goalRevision(2).build(), first.candidateId(), 1))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void argumentErrorWithoutCandidateDoesNotKeepTaskPending() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    fixture.candidates.invalidInput(
        fixture.lease,
        "bad-input",
        Map.of("bad", true),
        new DraftIssue("invalid_argument", "/", "bad input", null, Map.of()));
    var artifacts = mock(DocumentArtifactStore.class);
    when(artifacts.list(any())).thenReturn(List.of());
    var assessment =
        delivery(fixture.store, artifacts, fixture.tasks)
            .assess(runInput(fixture.lease), new EngineRunResult.Completed("已完成回答", List.of()));
    assertThat(assessment.verdict()).isEqualTo(DeliveryVerdict.COMPLETE);
  }

  @Test
  void readyCandidateNeedsWorkInProgressWhileStoppedCandidateIsNotComplete() {
    var readyFixture = new DocumentCandidateTest();
    readyFixture.setup();
    readyFixture.candidates.prepare(
        readyFixture.lease, "ready", DocumentCandidateTest.command(60, 40, null, null));
    var emptyArtifacts = mock(DocumentArtifactStore.class);
    when(emptyArtifacts.list(any())).thenReturn(List.of());
    var readyProgress =
        delivery(readyFixture.store, emptyArtifacts, readyFixture.tasks)
            .assessProgress(runInput(readyFixture.lease), null);
    assertThat(readyProgress.verdict()).isEqualTo(DeliveryVerdict.NEEDS_WORK);
    assertThat(readyProgress.retryInstruction()).isNotBlank();

    var failedFixture = new DocumentCandidateTest();
    failedFixture.setup();
    var invalid =
        failedFixture.candidates.prepare(
            failedFixture.lease, "invalid", DocumentCandidateTest.command(70, 50, null, null));
    failedFixture.candidates.stopAfterNoProgress(
        failedFixture.lease, invalid.candidateId(), invalid.candidateVersion());
    var stoppedAssessment =
        delivery(failedFixture.store, emptyArtifacts, failedFixture.tasks)
            .assess(
                runInput(failedFixture.lease),
                new EngineRunResult.Completed("结构仍不合法，暂时无法保存。", List.of()));
    assertThat(stoppedAssessment.verdict()).isNotEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(stoppedAssessment.blockerCode()).isEqualTo("document_candidate_pending");
  }

  @Test
  void artifactDeliveryRequiresBindingAndPreservesUnknownUpload() {
    var fixture = new ArtifactRecoveryTest();
    var ready = DocumentArtifact.builder().id("artifact").state(ArtifactState.READY).build();
    var emptyCandidates = mock(DocumentCandidateStore.class);
    when(emptyCandidates.list(any())).thenReturn(List.of());
    when(fixture.store.list(fixture.lease)).thenReturn(List.of(ready));
    var delivery = delivery(emptyCandidates, fixture.store, fixture.tasks);
    assertThat(delivery.assessProgress(runInput(fixture.lease), null).verdict())
        .isEqualTo(DeliveryVerdict.NEEDS_WORK);

    var unknown = ready.toBuilder().state(ArtifactState.PREPARING).uploadStarted(true).build();
    when(fixture.store.list(fixture.lease)).thenReturn(List.of(unknown));
    var assessment =
        delivery.assess(
            runInput(fixture.lease), new EngineRunResult.Completed("作品上传未确认", List.of()));
    assertThat(assessment.verdict()).isNotEqualTo(DeliveryVerdict.COMPLETE);
    assertThat(assessment.blockerCode()).isEqualTo("document_candidate_pending");
  }

  @Test
  void discardIsDurableIdempotentAndCannotDiscardSubmittedOrOtherOwners() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var prepared =
        fixture.candidates.prepare(
            fixture.lease, "first", DocumentCandidateTest.command(60, 40, null, null));
    var reference =
        ModelReference.builder()
            .ref("ref")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId(prepared.candidateId())
            .version(1)
            .digest(prepared.digest())
            .build();
    var result = fixture.candidates.discard(fixture.lease, "discard", reference, "无法满足要求");
    assertThat(result.status()).isEqualTo("abandoned");
    assertThat(fixture.candidates.discard(fixture.lease, "discard", reference, "无法满足要求"))
        .isEqualTo(result);
    var attemptedRevision =
        fixture.candidates.prepare(
            fixture.lease,
            "after-discard",
            DocumentCandidateTest.command(60, 40, prepared.candidateId(), 1));
    assertThat(attemptedRevision.status()).isNotEqualTo("ready");
    assertThatThrownBy(
            () -> fixture.candidates.discard(fixture.lease, "discard", reference, "different"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                fixture.candidates.discard(
                    fixture.lease.toBuilder().ownerId("other").build(), "other", reference, "x"))
        .isInstanceOf(BusinessException.class);

    var submittedFixture = new DocumentCandidateTest();
    submittedFixture.setup();
    var submitted =
        submittedFixture.candidates.prepare(
            submittedFixture.lease, "first", DocumentCandidateTest.command(60, 40, null, null));
    var stored = submittedFixture.store.data.get(submitted.candidateId());
    submittedFixture.store.data.put(
        stored.id(), stored.toBuilder().state(CandidateState.SUBMITTED).build());
    var submittedRef =
        reference.toBuilder().objectId(submitted.candidateId()).digest(submitted.digest()).build();
    assertThatThrownBy(
            () ->
                submittedFixture.candidates.discard(
                    submittedFixture.lease, "pending", submittedRef, "x"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void artifactDiscardRejectsPendingProposalAndUnknownUpload() {
    var fixture = new ArtifactRecoveryTest();
    var ready =
        DocumentArtifact.builder()
            .id("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .version(1)
            .sourceHash("hash")
            .state(ArtifactState.READY)
            .build();
    fixture.records.put("artifact", ready);
    var reference =
        ModelReference.builder()
            .ref("ref")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("artifact")
            .version(1)
            .digest("hash")
            .build();
    when(fixture.store.unresolvedBinding(fixture.lease, "artifact", 1)).thenReturn(true);
    assertThatThrownBy(
            () -> fixture.artifacts.discard(fixture.lease, "pending", reference, "abandon"))
        .isInstanceOf(BusinessException.class);
    when(fixture.store.unresolvedBinding(fixture.lease, "artifact", 1)).thenReturn(false);
    fixture.records.put(
        "artifact", ready.toBuilder().state(ArtifactState.PREPARING).uploadStarted(true).build());
    assertThatThrownBy(
            () -> fixture.artifacts.discard(fixture.lease, "unknown", reference, "abandon"))
        .isInstanceOf(BusinessException.class);
    fixture.records.put("artifact", ready);
    var abandoned = fixture.artifacts.discard(fixture.lease, "discard", reference, "cannot use");
    assertThat(abandoned.state().getCode()).isEqualTo("abandoned");
    assertThat(abandoned.abandonReason()).isEqualTo("cannot use");
    assertThatThrownBy(
            () ->
                fixture.artifacts.prepare(
                    fixture.lease,
                    "revise-abandoned",
                    fixture.command.toBuilder().artifactId("artifact").expectedVersion(1).build()))
        .isInstanceOf(BusinessException.class);
    when(fixture.store.call(fixture.lease, "discard")).thenReturn(Optional.of(abandoned));
    assertThat(fixture.artifacts.discard(fixture.lease, "discard", reference, "cannot use"))
        .isEqualTo(abandoned);
    assertThatThrownBy(
            () -> fixture.artifacts.discard(fixture.lease, "discard", reference, "different"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void emptyFinalAnswerWithoutDeliveredItemsIsBlocked() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var emptyArtifacts = mock(DocumentArtifactStore.class);
    when(emptyArtifacts.list(any())).thenReturn(List.of());
    var assessment =
        delivery(fixture.store, emptyArtifacts, fixture.tasks)
            .assess(runInput(fixture.lease), new EngineRunResult.Completed("", List.of()));
    assertThat(assessment.verdict()).isEqualTo(DeliveryVerdict.BLOCKED);
    assertThat(assessment.blockerCode()).isNotBlank();
  }
}
