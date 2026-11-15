package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.Map;
import org.junit.jupiter.api.Test;

class CandidateSettlementTest {
  @Test
  void verificationReadsTheExactFrozenVersionAndRejectsOtherScope() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var first =
        fixture.candidates.prepareV2(
            fixture.lease, "first-verification", DocumentCandidateTest.command(60, 40, null, null));
    var original = fixture.candidates.verification(fixture.lease, first.candidateId(), 1);
    fixture.candidates.prepareV2(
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
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThatThrownBy(
            () ->
                fixture.candidates.verification(
                    fixture.lease.toBuilder().goalRevision(2).build(), first.candidateId(), 1))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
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
    assertThat(fixture.candidates.settlement(fixture.lease).status()).isEqualTo("clear");
  }

  @Test
  void readyCandidateNeedsApprovalWhileStoppedCandidateIsIncomplete() {
    var readyFixture = new DocumentCandidateTest();
    readyFixture.setup();
    readyFixture.candidates.prepareV2(
        readyFixture.lease, "ready", DocumentCandidateTest.command(60, 40, null, null));
    assertThat(readyFixture.candidates.settlement(readyFixture.lease).status())
        .isEqualTo("needs_approval");

    var failedFixture = new DocumentCandidateTest();
    failedFixture.setup();
    var invalid =
        failedFixture.candidates.prepareV2(
            failedFixture.lease, "invalid", DocumentCandidateTest.command(70, 50, null, null));
    failedFixture.candidates.stopAfterNoProgress(
        failedFixture.lease, invalid.candidateId(), invalid.candidateVersion());
    assertThat(failedFixture.candidates.settlement(failedFixture.lease).status())
        .isEqualTo("incomplete");
  }

  @Test
  void artifactSettlementRequiresBindingAndPreservesUnknownUpload() {
    var fixture = new ArtifactRecoveryTest();
    var ready =
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id("artifact")
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.READY)
            .build();
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(ready));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("needs_approval");
    var unknown =
        ready.toBuilder()
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.PREPARING)
            .uploadStarted(true)
            .build();
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(unknown));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("incomplete");
  }

  @Test
  void discardIsDurableIdempotentAndCannotDiscardSubmittedOrOtherOwners() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var prepared =
        fixture.candidates.prepareV2(
            fixture.lease, "first", DocumentCandidateTest.command(60, 40, null, null));
    var reference =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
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
    assertThat(fixture.candidates.settlement(fixture.lease).status()).isEqualTo("incomplete");
    var attemptedRevision =
        fixture.candidates.prepareV2(
            fixture.lease,
            "after-discard",
            DocumentCandidateTest.command(60, 40, prepared.candidateId(), 1));
    assertThat(attemptedRevision.status()).isNotEqualTo("ready");
    assertThatThrownBy(
            () -> fixture.candidates.discard(fixture.lease, "discard", reference, "different"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThatThrownBy(
            () ->
                fixture.candidates.discard(
                    fixture.lease.toBuilder().ownerId("other").build(), "other", reference, "x"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);

    var submittedFixture = new DocumentCandidateTest();
    submittedFixture.setup();
    var submitted =
        submittedFixture.candidates.prepareV2(
            submittedFixture.lease, "first", DocumentCandidateTest.command(60, 40, null, null));
    var stored = submittedFixture.store.data.get(submitted.candidateId());
    submittedFixture.store.data.put(
        stored.id(),
        stored.toBuilder()
            .state(com.donts.backend.agent.application.content.dto.CandidateState.SUBMITTED)
            .build());
    var submittedRef =
        reference.toBuilder().objectId(submitted.candidateId()).digest(submitted.digest()).build();
    assertThatThrownBy(
            () ->
                submittedFixture.candidates.discard(
                    submittedFixture.lease, "pending", submittedRef, "x"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void abandonedIntermediateArtifactRequiresBoundFinalAndNoOtherPendingWork() {
    var fixture = new ArtifactRecoveryTest();
    var abandoned =
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id("old")
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.ABANDONED)
            .build();
    var bound =
        abandoned.toBuilder()
            .id("final")
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.BOUND)
            .build();
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(abandoned));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("incomplete");
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(abandoned, bound));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("clear");
    var pending =
        bound.toBuilder()
            .id("pending")
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.PREPARING)
            .uploadStarted(true)
            .build();
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(abandoned, bound, pending));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("incomplete");
    var ready =
        pending.toBuilder()
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.READY)
            .build();
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(abandoned, bound, ready));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("needs_approval");
  }

  @Test
  void artifactDiscardRejectsPendingProposalAndUnknownUpload() {
    var fixture = new ArtifactRecoveryTest();
    var ready =
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .version(1)
            .sourceHash("hash")
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.READY)
            .build();
    fixture.records.put("artifact", ready);
    var reference =
        com.donts.backend.agent.application.content.dto.ModelReference.builder()
            .ref("ref")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("artifact")
            .version(1)
            .digest("hash")
            .build();
    org.mockito.Mockito.when(fixture.store.unresolvedBinding(fixture.lease, "artifact", 1))
        .thenReturn(true);
    assertThatThrownBy(
            () -> fixture.artifacts.discard(fixture.lease, "pending", reference, "abandon"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    org.mockito.Mockito.when(fixture.store.unresolvedBinding(fixture.lease, "artifact", 1))
        .thenReturn(false);
    fixture.records.put(
        "artifact",
        ready.toBuilder()
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.PREPARING)
            .uploadStarted(true)
            .build());
    assertThatThrownBy(
            () -> fixture.artifacts.discard(fixture.lease, "unknown", reference, "abandon"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    fixture.records.put("artifact", ready);
    var abandoned = fixture.artifacts.discard(fixture.lease, "discard", reference, "cannot use");
    assertThat(abandoned.state().getCode()).isEqualTo("abandoned");
    assertThat(abandoned.abandonReason()).isEqualTo("cannot use");
    assertThatThrownBy(
            () ->
                fixture.artifacts.prepareV2(
                    fixture.lease,
                    "revise-abandoned",
                    fixture.command.toBuilder().artifactId("artifact").expectedVersion(1).build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    org.mockito.Mockito.when(fixture.store.list(fixture.lease))
        .thenReturn(java.util.List.of(abandoned));
    assertThat(fixture.artifacts.settlement(fixture.lease).status()).isEqualTo("incomplete");
    org.mockito.Mockito.when(fixture.store.call(fixture.lease, "discard"))
        .thenReturn(java.util.Optional.of(abandoned));
    assertThat(fixture.artifacts.discard(fixture.lease, "discard", reference, "cannot use"))
        .isEqualTo(abandoned);
    assertThatThrownBy(
            () -> fixture.artifacts.discard(fixture.lease, "discard", reference, "different"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void stoppedCandidateKeepsIncompleteExplanation() {
    var fixture = new DocumentCandidateTest();
    fixture.setup();
    var invalid =
        fixture.candidates.prepareV2(
            fixture.lease, "bad", DocumentCandidateTest.command(70, 50, null, null));
    fixture.candidates.stopAfterNoProgress(fixture.lease, invalid.candidateId(), 1);
    var outcome =
        com.donts.backend.agent.application.task.dto.AgentExecutionOutcome.fromSettlement(
            "结构仍不合法，暂时无法保存。", fixture.candidates.settlement(fixture.lease));
    assertThat(outcome.goalSatisfied()).isFalse();
    assertThat(outcome.answer()).isEqualTo("结构仍不合法，暂时无法保存。");
    assertThat(outcome.blocker()).isEqualTo("document_candidate_pending");
  }

  @Test
  void clearSettlementWithoutFinalAnswerIsNotSatisfied() {
    var outcome =
        com.donts.backend.agent.application.task.dto.AgentExecutionOutcome.fromSettlement(
            "",
            new com.donts.backend.agent.application.content.dto.CandidateSettlement("clear", null));
    assertThat(outcome.goalSatisfied()).isFalse();
    assertThat(outcome.blocker()).isEqualTo("model_output_incomplete");
  }
}
