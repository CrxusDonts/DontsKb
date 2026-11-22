package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.application.contentdraft.ContentDrafts;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;

class DocumentCandidateTest {
  final TaskStore tasks = mock(TaskStore.class);
  final ApprovalService approvals = mock(ApprovalService.class);
  final KnowledgeApi knowledge = mock(KnowledgeApi.class);
  final MemoryStore store = new MemoryStore();
  final DocumentCandidates candidates =
      new DocumentCandidates(
          store,
          new ContentDrafts(
              new MarkdownExchangeService(
                  new CommonMarkMarkdownCodec(),
                  mock(DocumentService.class),
                  mock(ObjectProvider.class)),
              new com.donts.backend.knowledge.application.content.DocumentAssetValidator(
                  mock(ObjectProvider.class))),
          knowledge,
          mock(KnowledgeEditApi.class),
          approvals,
          mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
          tasks);
  final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .taskId("task")
          .goalRevision(1)
          .kind(TaskKind.AGENT)
          .build();

  static CandidateCommand command(int left, int right, String id, Integer version) {
    Map<String, Object> a =
        Map.of(
            "type",
            "column",
            "content",
            List.of(
                Map.of(
                    "type", "paragraph", "content", List.of(Map.of("type", "text", "text", "左")))));
    Map<String, Object> b =
        Map.of(
            "type",
            "column",
            "content",
            List.of(
                Map.of(
                    "type", "paragraph", "content", List.of(Map.of("type", "text", "text", "右")))));
    Object body =
        Map.of(
            "type",
            "doc",
            "content",
            List.of(
                Map.of(
                    "type",
                    "columns",
                    "attrs",
                    Map.of("ratios", List.of(left, right)),
                    "content",
                    List.of(a, b))));
    return CandidateCommand.builder()
        .mode(CandidateMode.CREATE)
        .title("标题")
        .format("native")
        .body(body)
        .candidateId(id)
        .expectedVersion(version)
        .build();
  }

  @BeforeEach
  void setup() {
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(knowledge.renderMarkdown(any()))
        .thenReturn(new KnowledgeApi.MarkdownText("正文", List.of()));
  }

  @Test
  void invalidContentCanBeCorrectedWithoutCreatingAnApproval() {
    CandidateView first = candidates.prepareV2(lease, "bad", command(70, 50, null, null));
    assertThat(first.status()).isEqualTo("needs_correction");
    assertThat(first.issues())
        .singleElement()
        .satisfies(x -> assertThat(x.code()).isEqualTo("COLUMN_RATIOS_SUM_INVALID"));
    assertThat(first.digest()).isNull();
    CandidateView fixed =
        candidates.prepareV2(lease, "fix", command(60, 40, first.candidateId(), 1));
    assertThat(fixed.status()).isEqualTo("ready");
    assertThat(fixed.candidateVersion()).isEqualTo(2);
    assertThat(fixed.digest()).hasSize(64);
    assertThat(candidates.inspect(lease, fixed.candidateId(), 2).content().plainText())
        .isEqualTo("左\n右");
    verifyNoInteractions(approvals);
  }

  @Test
  void callsReplayButDifferentArgumentsCannotReuseTheCallId() {
    CandidateView first = candidates.prepareV2(lease, "bad", command(70, 50, null, null));
    assertThat(candidates.prepareV2(lease, "bad", command(70, 50, null, null))).isEqualTo(first);
    assertThat(store.data).hasSize(1);
    assertThatThrownBy(() -> candidates.prepareV2(lease, "bad", command(60, 40, null, null)))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void repeatingTheSameFailureStopsWithoutResettingByOmittingTheCandidateId() {
    CandidateView first = candidates.prepareV2(lease, "bad", command(70, 50, null, null));
    CandidateView stopped = candidates.stopAfterNoProgress(lease, first.candidateId(), 1);
    assertThat(stopped.status()).isEqualTo("repair_stopped");
    CandidateView reset = candidates.prepareV2(lease, "reset", command(60, 40, null, null));
    assertThat(reset.status()).isNotEqualTo("ready");
    assertThat(store.data).hasSize(1);
  }

  @Test
  void staleVersionsAndCrossOwnerReadsDoNotExposeOrApproveContent() {
    CandidateView first = candidates.prepareV2(lease, "ok", command(60, 40, null, null));
    CandidateView next =
        candidates.prepareV2(lease, "updated", command(50, 50, first.candidateId(), 1));
    assertThat(
            candidates.request(lease, "ask-old", first.candidateId(), 1, first.digest()).proposal())
        .isNull();
    assertThat(candidates.systemDecisions(lease)).containsKey("ask-old");
    assertThat(candidates.inspect(lease, first.candidateId(), 1).candidate().candidateVersion())
        .isEqualTo(1);
    assertThatThrownBy(
            () ->
                candidates.inspect(
                    lease.toBuilder().ownerId("other").build(), next.candidateId(), 2))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(approvals);
  }

  @Test
  void revisionUsesExactReferenceAndKeepsTheOriginalTarget() {
    CandidateView first = candidates.prepareV2(lease, "first-v2", command(60, 40, null, null));
    var ref =
        ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .objectId(first.candidateId())
            .version(1)
            .digest(first.digest())
            .build();
    CandidateCommand replacement = command(50, 50, null, null);
    CandidateView revised = candidates.revise(lease, "revise-v2", ref, replacement);
    assertThat(revised.candidateId()).isEqualTo(first.candidateId());
    assertThat(revised.candidateVersion()).isEqualTo(2);
    assertThat(candidates.revise(lease, "revise-v2", ref, replacement)).isEqualTo(revised);
    assertThatThrownBy(() -> candidates.revise(lease, "stale-v2", ref, replacement))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void v2UsesFrozenRepairLimitsInsteadOfLegacyThreeVersions() {
    var policy =
        com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
            .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
            .build();
    var scoped = lease.toBuilder().policy(policy).build();
    var first = candidates.prepareV2(scoped, "v2-first", command(70, 50, null, null));
    var ref1 =
        ModelReference.builder()
            .ref("one")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId(first.candidateId())
            .version(1)
            .digest(DocumentCandidates.referenceDigest(first))
            .build();
    var second = candidates.revise(scoped, "v2-second", ref1, command(70, 45, null, null));
    var ref2 =
        ModelReference.builder()
            .ref("two")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId(first.candidateId())
            .version(2)
            .digest(DocumentCandidates.referenceDigest(second))
            .build();
    var third = candidates.revise(scoped, "v2-third", ref2, command(70, 40, null, null));
    assertThat(third.candidateVersion()).isEqualTo(3);
    assertThat(third.status()).isEqualTo("needs_correction");
  }

  @Test
  void unchangedV2CorrectionRecordsCallWithoutCreatingNewVersion() {
    var first = candidates.prepareV2(lease, "same-source-first", command(70, 50, null, null));
    var ref =
        ModelReference.builder()
            .ref("opaque")
            .kind("candidate")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId(first.candidateId())
            .version(1)
            .digest(DocumentCandidates.referenceDigest(first))
            .build();
    var repeated = candidates.revise(lease, "same-source-revise", ref, command(70, 50, null, null));
    assertThat(repeated.candidateVersion()).isEqualTo(1);
    assertThat(store.call(lease, "same-source-revise")).isPresent();
    assertThat(store.repairs).isZero();
  }

  @Test
  void noProgressEvidenceComesFromStoredCompilerDiagnostics() {
    var first = candidates.prepareV2(lease, "diagnostic", command(70, 50, null, null));
    var evidence =
        candidates.correctionEvidence(lease, first.candidateId(), first.candidateVersion());
    assertThat(evidence.sourceHash()).matches("[0-9a-f]{64}");
    assertThat(evidence.diagnosticsHash()).matches("[0-9a-f]{64}");
    assertThat(evidence.sourceHash()).isEqualTo(store.data.get(first.candidateId()).errorHash());
  }

  @Test
  void v2RequestArgumentErrorsDoNotConsumeCorrectionBudget() {
    var issue =
        new com.donts.backend.knowledge.api.draft.DraftIssue(
            "invalid_reference", "/candidateRef", "invalid", null, Map.of());
    var result =
        candidates.rejectRequestV2(
            lease, "bad-reference", Map.of("candidateRef", "invented"), issue);
    assertThat(result.proposal()).isNull();
    assertThat(store.repairs).isZero();
    assertThat(candidates.systemDecisions(lease)).containsKey("bad-reference");
  }

  @Test
  void noProgressStopsCurrentCandidateWithoutChangingItsReferenceDigest() {
    var first = candidates.prepareV2(lease, "no-progress", command(70, 50, null, null));
    var stopped = candidates.stopAfterNoProgress(lease, first.candidateId(), 1);
    assertThat(stopped.status()).isEqualTo("repair_stopped");
    assertThat(store.data.get(first.candidateId()).state()).isEqualTo(CandidateState.STOPPED);
    assertThat(DocumentCandidates.referenceDigest(store.data.get(first.candidateId()).view()))
        .isEqualTo(DocumentCandidates.referenceDigest(first));
  }

  @Test
  void validRequestBindsAnImmutableCandidateAndCannotCreateASecondProposal() {
    when(approvals.freezeCreate(any(), any(), any()))
        .thenReturn(
            com.donts.backend.agent.application.approval.dto.ProposalSummary.builder()
                .id("proposal")
                .status("pending")
                .build());
    CandidateView first = candidates.prepareV2(lease, "ok", command(60, 40, null, null));
    var request =
        candidates.request(
            lease, "ask", first.candidateId(), first.candidateVersion(), first.digest());
    assertThat(request.proposal().id()).isEqualTo("proposal");
    assertThat(store.data.get(first.candidateId()).state()).isEqualTo(CandidateState.SUBMITTED);
    assertThat(
            candidates
                .request(
                    lease,
                    "ask-again",
                    first.candidateId(),
                    first.candidateVersion(),
                    first.digest())
                .proposal())
        .isNull();
  }

  @Test
  void revokedLeaseIsNeverTurnedIntoCorrectableContent() {
    doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST)).when(tasks).fenced(any(), any());
    assertThatThrownBy(() -> candidates.prepareV2(lease, "bad", command(70, 50, null, null)))
        .isInstanceOf(BusinessException.class);
    assertThat(store.data).isEmpty();
  }

  @Test
  void lastInvalidCorrectionStopsDurablyAtTheCandidateBudget() {
    var first = candidates.prepareV2(lease, "first", command(70, 50, null, null));
    var second = candidates.prepareV2(lease, "second", command(71, 50, first.candidateId(), 1));
    var third = candidates.prepareV2(lease, "third", command(72, 50, first.candidateId(), 2));
    assertThat(third.status()).isEqualTo("needs_correction");
    assertThat(third.repairAttemptsRemaining()).isZero();
    assertThat(candidates.inspect(lease, first.candidateId(), 3).state())
        .isEqualTo("needs_correction");
    var fourth = candidates.prepareV2(lease, "fourth", command(60, 40, first.candidateId(), 3));
    assertThat(fourth.issues())
        .singleElement()
        .satisfies(issue -> assertThat(issue.code()).isEqualTo("REPAIR_BUDGET_EXHAUSTED"));
    assertThat(fourth.repairAttemptsRemaining()).isZero();
    assertThat(store.repairs).isEqualTo(2);
  }

  @Test
  void malformedPreparationCannotBeReportedAsTaskCompletionWithoutASettledCandidate() {
    var issue =
        new com.donts.backend.knowledge.api.draft.DraftIssue(
            "INVALID_ARGUMENT", "/body", "body required", null, Map.of());
    candidates.invalidInput(lease, "malformed", Map.of("format", "native"), issue);
    assertThatThrownBy(() -> candidates.requireSettled(lease))
        .isInstanceOf(CandidatePendingException.class);
  }

  @Test
  void unvalidatedMermaidCannotBeApprovedBySmugglingItThroughNativeOrMarkdown() {
    var command =
        CandidateCommand.builder()
            .mode(CandidateMode.CREATE)
            .title("图表")
            .format("markdown")
            .body("```mermaid\nflowchart TD; A-->B\n```")
            .build();
    var result = candidates.prepareV2(lease, "unvalidated-diagram", command);
    assertThat(result.status()).isEqualTo("needs_correction");
    assertThat(result.issues())
        .anySatisfy(issue -> assertThat(issue.code()).isEqualTo("ARTIFACT_PROOF_REQUIRED"));
    assertThat(result.digest()).isNull();
    verifyNoInteractions(approvals);
  }

  @Test
  void aRequestForANonexistentCandidateCannotBeMistakenForCompletedWriting() {
    var decision = candidates.request(lease, "missing-request", "missing", 1, "a".repeat(64));
    assertThat(decision.proposal()).isNull();
    assertThatThrownBy(() -> candidates.requireSettled(lease))
        .isInstanceOf(CandidatePendingException.class);
    assertThat(store.repairs).isEqualTo(1);
  }

  static class MemoryStore implements DocumentCandidateStore {
    final Map<String, DocumentCandidate> data = new LinkedHashMap<>();
    final Map<String, DocumentCandidate> versions = new LinkedHashMap<>();
    final Map<String, CandidateCall> calls = new LinkedHashMap<>();
    final Map<String, String> decisions = new LinkedHashMap<>();
    int repairs;

    public Optional<DocumentCandidate> find(ExecutionLease l, String id) {
      return Optional.ofNullable(data.get(id))
          .filter(
              v ->
                  v.ownerId().equals(l.ownerId())
                      && v.taskId().equals(l.taskId())
                      && v.goalRevision() == l.goalRevision());
    }

    public Optional<DocumentCandidate> findVersion(ExecutionLease l, String id, int version) {
      return find(l, id).isEmpty()
          ? Optional.empty()
          : Optional.ofNullable(versions.get(id + ":" + version));
    }

    public Optional<DocumentCandidate> active(ExecutionLease l, String target) {
      return data.values().stream()
          .filter(
              v ->
                  find(l, v.id()).isPresent()
                      && v.targetKey().equals(target)
                      && v.state() != CandidateState.SUBMITTED
                      && v.state() != CandidateState.ABANDONED)
          .findFirst();
    }

    public List<DocumentCandidate> list(ExecutionLease l) {
      return data.values().stream().filter(v -> find(l, v.id()).isPresent()).toList();
    }

    public void save(DocumentCandidate v) {
      data.put(v.id(), v);
      versions.putIfAbsent(v.id() + ":" + v.version(), v);
    }

    public void renewExpiredProposal(
        ExecutionLease lease, String id, int version, String expired, String replacement) {
      var candidate =
          find(lease, id)
              .filter(
                  v ->
                      v.state() == CandidateState.SUBMITTED
                          && v.version() == version
                          && expired.equals(v.proposalId()))
              .orElseThrow();
      save(candidate.toBuilder().proposalId(replacement).build());
    }

    public Optional<CandidateCall> call(ExecutionLease l, String id) {
      return Optional.ofNullable(calls.get(l.taskId() + ":" + l.goalRevision() + ":" + id));
    }

    public void record(ExecutionLease l, String id, CandidateCall call) {
      calls.put(l.taskId() + ":" + l.goalRevision() + ":" + id, call);
    }

    public int failures(ExecutionLease l, String hash) {
      return (int) calls.values().stream().filter(c -> c.inputHash().equals(hash)).count();
    }

    public int repairs(ExecutionLease l) {
      return repairs;
    }

    public void reserveRepair(ExecutionLease l, int maximum) {
      repairs++;
    }

    public Map<String, String> systemDecisions(ExecutionLease l) {
      return Map.copyOf(decisions);
    }

    public void systemDecision(ExecutionLease l, String call, String reason) {
      decisions.put(call, reason);
    }
  }
}
