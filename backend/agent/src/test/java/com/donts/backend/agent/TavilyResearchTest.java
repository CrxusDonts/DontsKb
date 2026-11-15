package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.TavilyResearch;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.*;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class TavilyResearchTest {
  final TaskStore tasks = mock(TaskStore.class);
  final TavilyGateway gateway = mock(TavilyGateway.class);
  final Map<String, TavilyResearchJob> data = new HashMap<>();
  final TavilyResearchStore store =
      new TavilyResearchStore() {
        public Optional<TavilyResearchJob> find(ExecutionLease l) {
          return Optional.ofNullable(
              data.get(l.ownerId() + ":" + l.taskId() + ":" + l.goalRevision()));
        }

        public TavilyResearchJob reserve(TavilyResearchJob candidate) {
          return data.computeIfAbsent(
              candidate.ownerId() + ":" + candidate.taskId() + ":" + candidate.goalRevision(),
              k -> candidate);
        }

        public void submitted(String id, String request) {
          replace(id, TavilyResearchState.SUBMITTED, request, null);
        }

        public void failed(String id, String reason, boolean unknown) {
          replace(
              id, unknown ? TavilyResearchState.UNKNOWN : TavilyResearchState.FAILED, null, reason);
        }

        public void completed(String id) {
          TavilyResearchJob old = byId(id);
          replace(id, TavilyResearchState.COMPLETED, old.requestId(), null);
        }

        void replace(String id, TavilyResearchState state, String request, String reason) {
          TavilyResearchJob old = byId(id);
          data.put(
              old.ownerId() + ":" + old.taskId() + ":" + old.goalRevision(),
              old.toBuilder().state(state).requestId(request).reason(reason).build());
        }

        TavilyResearchJob byId(String id) {
          return data.values().stream().filter(j -> j.id().equals(id)).findFirst().orElseThrow();
        }
      };
  final TavilyResearch operations = new TavilyResearch(store, gateway, tasks);
  final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .taskId("task")
          .runId("run")
          .goalRevision(1)
          .kind(TaskKind.AGENT)
          .build();
  final TavilyRequest request =
      TavilyRequest.parse(TavilyOperation.RESEARCH, Map.of("input", "Scoped research"));
  final String remote = "00000000-0000-4000-8000-000000000001";

  @BeforeEach
  void setup() {
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.credentialVersion(any(), any())).thenReturn("credential-version");
    when(tasks.fenced(any(), any()))
        .thenAnswer(invocation -> ((Supplier<?>) invocation.getArgument(1)).get());
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(remote, "submitted", null));
  }

  @Test
  void repeatedSubmissionReusesThePersistedHandleWithoutAnotherPaidRequest() {
    TavilyResearchJob first = operations.start(lease, request, () -> true);
    assertThat(first.requestId()).isEqualTo(remote);
    assertThat(operations.start(lease, request, () -> true).id()).isEqualTo(first.id());
    verify(gateway, times(1)).execute(any(), any(), any(), any(), any());
    assertThatThrownBy(
            () ->
                operations.start(
                    lease,
                    TavilyRequest.parse(TavilyOperation.RESEARCH, Map.of("input", "different")),
                    () -> true))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void ownerTaskAndGoalRevisionAreRequiredBeforeLookingUpAnExternalJob() {
    TavilyResearchJob job = operations.start(lease, request, () -> true);
    for (ExecutionLease other :
        List.of(
            lease.toBuilder().ownerId("other").build(),
            lease.toBuilder().taskId("other").build(),
            lease.toBuilder().goalRevision(2).build())) {
      assertThatThrownBy(() -> operations.result(other, job.id(), () -> true))
          .isInstanceOf(BusinessException.class);
    }
    verify(gateway, times(1)).execute(any(), any(), any(), any(), any());
  }

  @Test
  void aRevokedOrBudgetRejectedLeaseDoesNotDispatchAndNeverBecomesUnknown() {
    doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST)).when(tasks).fenced(any(), any());
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(BusinessException.class);
    assertThat(data).isEmpty();
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void definitiveProviderRejectionIsFailedButLostSubmissionResponseIsUnknown() {
    doThrow(new TavilyCallException("unauthorized", false))
        .when(gateway)
        .execute(any(), any(), any(), any(), any());
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(TavilyCallException.class);
    assertThat(store.find(lease).orElseThrow().state()).isEqualTo(TavilyResearchState.FAILED);
    data.clear();
    doThrow(new TavilyCallException("timeout", true))
        .when(gateway)
        .execute(any(), any(), any(), any(), any());
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(TavilyCallException.class);
    assertThat(store.find(lease).orElseThrow().state()).isEqualTo(TavilyResearchState.UNKNOWN);
    operations.start(lease, request, () -> true);
    verify(gateway, times(2)).execute(any(), any(), any(), any(), any());
  }

  @Test
  void persistedIntentAfterCrashCannotBeSubmittedAgainAndPendingResearchCannotComplete() {
    TavilyResearchJob intent =
        TavilyResearchJob.builder()
            .id(UUID.randomUUID().toString())
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .inputHash(TavilyResearch.fingerprint(request))
            .credentialVersion("credential-version")
            .state(TavilyResearchState.PREPARED)
            .build();
    store.reserve(intent);
    assertThat(operations.start(lease, request, () -> true).id()).isEqualTo(intent.id());
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
    assertThatThrownBy(() -> operations.requireSettled(lease))
        .isInstanceOf(TavilyResearchIncompleteException.class);
  }

  @Test
  void resumeQueriesOnlyTheOriginalBoundRequestAndDoesNotStartANewResearch() {
    TavilyResearchJob job = operations.start(lease, request, () -> true);
    ExecutionLease resumed = lease.toBuilder().runId("new-run").fencing(2).build();
    when(gateway.execute(
            any(), any(), argThat(r -> r.operation() == TavilyOperation.RESULT), any(), any()))
        .thenReturn(new TavilyResponse(remote, "completed", "report"));
    assertThat(operations.result(resumed, job.id(), () -> true).text()).isEqualTo("report");
    verify(gateway)
        .execute(
            any(),
            any(),
            argThat(
                r ->
                    r.operation() == TavilyOperation.RESULT
                        && remote.equals(r.parameters().get("researchId"))),
            any(),
            any());
    assertThatThrownBy(() -> operations.requireSettled(resumed))
        .isInstanceOf(TavilyResearchIncompleteException.class);
    operations.completed(resumed, job.id());
    assertThatCode(() -> operations.requireSettled(resumed)).doesNotThrowAnyException();
    when(gateway.credentialVersion(any(), any())).thenReturn("rotated-key");
    assertThat(operations.result(resumed, job.id(), () -> true).text()).isEqualTo("report");
    verify(gateway, times(2))
        .execute(
            eq("owner"),
            eq("credential-version"),
            argThat(r -> r.operation() == TavilyOperation.RESULT),
            any(),
            any());
  }

  @Test
  void losingLeaseAfterReceivingTheHandleKeepsItRecoverableWithoutResubmission() {
    java.util.concurrent.atomic.AtomicBoolean revoked =
        new java.util.concurrent.atomic.AtomicBoolean();
    doAnswer(
            invocation -> {
              if (revoked.get()) throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
              return ((Supplier<?>) invocation.getArgument(1)).get();
            })
        .when(tasks)
        .fenced(any(), any());
    doAnswer(
            invocation -> {
              revoked.set(true);
              return new TavilyResponse(remote, "submitted", null);
            })
        .when(gateway)
        .execute(any(), any(), any(), any(), any());
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(BusinessException.class);
    TavilyResearchJob saved = store.find(lease).orElseThrow();
    assertThat(saved.requestId()).isEqualTo(remote);
    assertThat(saved.state()).isEqualTo(TavilyResearchState.SUBMITTED);
  }

  @Test
  void authorizationFailureImmediatelyBeforeDispatchIsRecordedAsFailed() {
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenAnswer(
            invocation -> {
              throw new BusinessException(ErrorCode.UNAUTHENTICATED);
            });
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(BusinessException.class);
    assertThat(store.find(lease).orElseThrow().state()).isEqualTo(TavilyResearchState.FAILED);
  }

  @Test
  void cancellationBeforeTheDispatchAuthorizationDoesNotCreateAnUnknownOperation() {
    doAnswer(
            invocation -> {
              throw new CancellationException();
            })
        .when(gateway)
        .execute(any(), any(), any(), any(), any());
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(CancellationException.class);
    assertThat(store.find(lease).orElseThrow().state()).isEqualTo(TavilyResearchState.FAILED);
  }

  @Test
  void cancellationAfterDispatchAuthorizationRemainsUnknownAndCannotBeResubmitted() {
    doAnswer(
            invocation -> {
              ((Runnable) invocation.getArgument(3)).run();
              throw new CancellationException();
            })
        .when(gateway)
        .execute(any(), any(), any(), any(), any());
    assertThatThrownBy(() -> operations.start(lease, request, () -> true))
        .isInstanceOf(CancellationException.class);
    assertThat(store.find(lease).orElseThrow().state()).isEqualTo(TavilyResearchState.UNKNOWN);
    operations.start(lease, request, () -> true);
    verify(gateway, times(1)).execute(any(), any(), any(), any(), any());
  }
}
