package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class SandboxRunsTest {
  @Test
  void unknownCreationCannotDispatchAgainAndHoldsOwnerSlotUntilVerifiedClosed() {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var availability = mock(SandboxAvailability.class);
    var control = mock(SandboxControl.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true);
    when(availability.available("owner")).thenReturn(true);
    when(availability.credentialVersion("owner", "task")).thenReturn("version");
    when(store.options(any(), any())).thenReturn(ExecutionInputs.empty());
    when(store.template(any(), any())).thenReturn("fixed");
    when(store.epoch(any(), any())).thenReturn(1);
    when(store.remainingMillis(any(), any())).thenReturn(600000L);
    var current = new AtomicReference<SandboxRun>();
    when(store.activeOwner("owner")).thenAnswer(c -> Optional.ofNullable(current.get()));
    when(store.find(eq("owner"), any())).thenAnswer(c -> Optional.ofNullable(current.get()));
    doAnswer(
            c -> {
              current.set(c.getArgument(0));
              return null;
            })
        .when(store)
        .insert(any());
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              current.set(c.getArgument(0));
              return true;
            });
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            availability,
            control,
            Clock.fixed(Instant.parse("2026-11-14T00:00:00Z"), ZoneOffset.UTC));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .fencing(1)
            .goalRevision(1)
            .build();
    var begun = runs.begin(lease);
    assertThat(begun.creationSettleAt()).isEqualTo(Instant.parse("2026-11-14T00:00:45Z"));
    assertThat(runs.dispatching(lease, begun.id())).isTrue();
    assertThat(runs.dispatching(lease, begun.id())).isFalse();
    assertThat(current.get().status()).isEqualTo("unknown");
    assertThatThrownBy(() -> runs.begin(lease.toBuilder().taskId("other").runId("other").build()))
        .isInstanceOf(RuntimeException.class);
    when(control.findCreation("owner", "version", begun.operationId())).thenReturn(List.of());
    runs.reconcile(current.get());
    assertThat(current.get().status()).isEqualTo("unknown"); // 45秒核实窗口内空目录不关闭，避免遗漏远端延迟可见实例。
    var afterSettleWindow =
        new SandboxRuns(
            tasks,
            store,
            identity,
            availability,
            control,
            Clock.fixed(Instant.parse("2026-11-14T00:00:46Z"), ZoneOffset.UTC));
    afterSettleWindow.reconcile(current.get());
    assertThat(current.get().status()).isEqualTo("closed");
    verify(store, times(1)).insert(any());
  }

  @Test
  void reconcileClosesImmediatelyOnceOrphanCreationIsFoundAndKilled() {
    var store = mock(SandboxStore.class);
    var control = mock(SandboxControl.class);
    var now = Instant.parse("2026-11-14T00:00:05Z");
    var unknownRun =
        SandboxRun.builder()
            .id("run-orphan")
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("op-orphan")
            .status("closing")
            .deadline(now.plusSeconds(595))
            .creationSettleAt(now.plusSeconds(40))
            .revision(2)
            .build();
    var state = new AtomicReference<>(unknownRun);
    when(store.find("owner", "run-orphan")).thenAnswer(c -> Optional.of(state.get()));
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              state.set(c.getArgument(0));
              return true;
            });
    when(control.findCreation("owner", "version", "op-orphan"))
        .thenReturn(List.of(new RemoteSandboxRef("orphan-1", "op-orphan", "running")), List.of());
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            control,
            Clock.fixed(now, ZoneOffset.UTC));

    runs.reconcile(unknownRun);
    verify(control).kill("owner", "version", "orphan-1");
    assertThat(state.get().status()).isEqualTo("closed");
  }

  @Test
  void closeBeforeDispatchClosesImmediatelyWithoutControlCalls() {
    var store = mock(SandboxStore.class);
    var control = mock(SandboxControl.class);
    var run =
        SandboxRun.builder()
            .id("run-pre")
            .ownerId("owner")
            .credentialVersion("version")
            .status("unknown")
            .executionStatus("dispatching")
            .revision(2)
            .build();
    var state = new AtomicReference<>(run);
    when(store.find("owner", "run-pre")).thenAnswer(c -> Optional.of(state.get()));
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              state.set(c.getArgument(0));
              return true;
            });
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            control,
            Clock.systemUTC());

    assertThat(runs.closeBeforeDispatch("owner", "run-pre", "sandbox_start_unconfirmed")).isTrue();
    assertThat(state.get().status()).isEqualTo("closed");
    assertThat(state.get().outcome()).isEqualTo("sandbox_start_unconfirmed");
    assertThat(state.get().executionStatus()).isEqualTo("unknown");
    verifyNoInteractions(control);
  }

  @Test
  void settleAndCloseCatchesDelayedOrphanOnSecondCheckAndReleasesSlot() {
    var store = mock(SandboxStore.class);
    var control = mock(SandboxControl.class);
    var now = Instant.parse("2026-11-14T00:00:05Z");
    var run =
        SandboxRun.builder()
            .id("run-delayed")
            .ownerId("owner")
            .credentialVersion("version")
            .operationId("op-delayed")
            .status("unknown")
            .deadline(now.plusSeconds(595))
            .creationSettleAt(now.plusSeconds(40))
            .revision(2)
            .build();
    var state = new AtomicReference<>(run);
    when(store.find("owner", "run-delayed")).thenAnswer(c -> Optional.of(state.get()));
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              state.set(c.getArgument(0));
              return true;
            });
    when(control.findCreation("owner", "version", "op-delayed"))
        .thenReturn(
            List.of(),
            List.of(new RemoteSandboxRef("orphan-delayed", "op-delayed", "running")),
            List.of());
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            control,
            Clock.fixed(now, ZoneOffset.UTC));

    assertThat(runs.settleAndClose("owner", "run-delayed", "sandbox_start_unconfirmed")).isTrue();
    verify(control).kill("owner", "version", "orphan-delayed");
    assertThat(state.get().status()).isEqualTo("closed");
  }

  @Test
  void revokedSessionFailsBeforeReservationAndNeverBecomesUnknown() {
    var tasks = mock(TaskStore.class);
    var store = mock(SandboxStore.class);
    var identity = mock(ExecutionIdentity.class);
    var control = mock(SandboxControl.class);
    var runs =
        new SandboxRuns(
            tasks, store, identity, mock(SandboxAvailability.class), control, Clock.systemUTC());
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .build();
    assertThatThrownBy(() -> runs.begin(lease)).isInstanceOf(RuntimeException.class);
    verifyNoInteractions(store, control);
  }

  @Test
  void lateLostResponseCannotResurrectAnAlreadyClosedOwnerSlot() {
    var store = mock(SandboxStore.class);
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("run")
            .ownerId("owner")
            .status("closed")
            .build();
    when(store.find("owner", "run")).thenReturn(Optional.of(run));
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            mock(SandboxControl.class),
            Clock.systemUTC());
    runs.unknown("owner", "run", "sandbox_command_unknown");
    verify(store, never()).save(any(), anyLong());
  }

  @Test
  void genericSessionClosePreservesTheRecordedFailureReason() {
    var store = mock(SandboxStore.class);
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("run")
            .ownerId("owner")
            .status("unknown")
            .outcome("sandbox_command_unknown")
            .revision(2)
            .build();
    when(store.find("owner", "run")).thenReturn(Optional.of(run));
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            mock(SandboxControl.class),
            Clock.systemUTC());
    assertThatThrownBy(() -> runs.requestClose("owner", "run", "session_closed"))
        .isInstanceOf(SandboxFailure.class);
    var saved = org.mockito.ArgumentCaptor.forClass(SandboxRun.class);
    verify(store, times(3)).save(saved.capture(), eq(2L));
    assertThat(saved.getAllValues().getFirst().outcome()).isEqualTo("sandbox_command_unknown");
  }

  @Test
  void commandBuilderMustNotExposeOutputInDiagnostics() {
    assertThat(
            SandboxCommand.builder()
                .stdout("PRIVATE_OUTPUT_MARKER")
                .stderr("PRIVATE_ERROR_MARKER")
                .toString())
        .doesNotContain("PRIVATE_OUTPUT_MARKER", "PRIVATE_ERROR_MARKER");
  }

  @Test
  void failedOptionalCheckpointCannotOverwriteUnknownExecution() {
    var store = mock(SandboxStore.class);
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("run")
            .ownerId("owner")
            .status("unknown")
            .outcome("sandbox_command_unknown")
            .revision(2)
            .build();
    when(store.find("owner", "run")).thenReturn(Optional.of(run));
    when(store.save(any(), anyLong())).thenReturn(true);
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            mock(SandboxControl.class),
            Clock.systemUTC());
    runs.checkpointFailed("owner", "run");
    verify(store, never()).save(any(), anyLong());
  }

  @Test
  void closingAnInFlightCommandRecordsUnknownWithoutInventingAnExitCode() {
    var store = mock(SandboxStore.class);
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("run")
            .ownerId("owner")
            .status("running")
            .executionStatus("dispatching")
            .revision(2)
            .build();
    when(store.find("owner", "run")).thenReturn(Optional.of(run));
    var runs =
        new SandboxRuns(
            mock(TaskStore.class),
            store,
            mock(ExecutionIdentity.class),
            mock(SandboxAvailability.class),
            mock(SandboxControl.class),
            Clock.systemUTC());
    assertThatThrownBy(() -> runs.requestClose("owner", "run", "execution_interrupted"))
        .isInstanceOf(SandboxFailure.class);
    var saved = org.mockito.ArgumentCaptor.forClass(SandboxRun.class);
    verify(store, times(3)).save(saved.capture(), eq(2L));
    assertThat(saved.getAllValues().getFirst().executionStatus()).isEqualTo("unknown");
  }

  @Test
  void taskBudgetDeadlineIsNotTruncatedToInitialSandboxTtl() throws Exception {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var availability = mock(SandboxAvailability.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true);
    when(availability.available("owner")).thenReturn(true);
    when(availability.credentialVersion("owner", "task")).thenReturn("version");
    when(store.template(any(), any())).thenReturn("template");
    when(store.remainingMillis(any(), any())).thenReturn(1_800_000L);
    var instant = Instant.parse("2026-11-15T00:00:00Z");
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            availability,
            mock(SandboxControl.class),
            Clock.fixed(instant, ZoneOffset.UTC));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    var run = runs.begin(lease);
    assertThat(run.deadline()).isEqualTo(instant.plusSeconds(600));
    assertThat(run.getClass().getMethod("taskDeadline").invoke(run))
        .isEqualTo(instant.plusSeconds(1800));
  }

  @Test
  void nearingExpiryRenewsOnlyOriginalInstanceAndFencesPersistedDeadline() {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var control = mock(SandboxControl.class);
    var now = Instant.parse("2026-11-15T00:10:00Z");
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .ownerId("owner")
            .taskId("task")
            .agentRunId("run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .remoteId("original")
            .deadline(now.plusSeconds(90))
            .taskDeadline(now.plusSeconds(1000))
            .revision(1)
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true);
    when(store.find("owner", "id")).thenReturn(Optional.of(run));
    when(store.remainingMillis("owner", "task")).thenReturn(1_000_000L);
    when(control.renew("owner", "version", "original", 600)).thenReturn(now.plusSeconds(590));
    when(store.save(any(), eq(1L))).thenReturn(true);
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            mock(SandboxAvailability.class),
            control,
            Clock.fixed(now, ZoneOffset.UTC));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(2)
            .build();
    assertThat(runs.renewIfNeeded(lease, "id").deadline()).isEqualTo(now.plusSeconds(590));
    verify(control).renew("owner", "version", "original", 600);
    verify(store).save(argThat(saved -> saved.deadline().equals(now.plusSeconds(590))), eq(1L));
    verify(tasks, times(3)).fenced(eq(lease), any());
  }

  @Test
  void revokedDuringRenewalCannotPublishNewDeadline() {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var control = mock(SandboxControl.class);
    var now = Instant.parse("2026-11-15T00:10:00Z");
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .ownerId("owner")
            .taskId("task")
            .agentRunId("run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .remoteId("original")
            .deadline(now.plusSeconds(90))
            .taskDeadline(now.plusSeconds(1000))
            .revision(1)
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true, true, true, false);
    when(store.find("owner", "id")).thenReturn(Optional.of(run));
    when(store.remainingMillis("owner", "task")).thenReturn(1_000_000L);
    when(control.renew("owner", "version", "original", 600)).thenReturn(now.plusSeconds(590));
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            mock(SandboxAvailability.class),
            control,
            Clock.fixed(now, ZoneOffset.UTC));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(2)
            .build();
    assertThatThrownBy(() -> runs.renewIfNeeded(lease, "id"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(store, never()).save(any(), anyLong());
  }

  @Test
  void reconnectDeadlineMustBeFencedAndPersistedForSameInstance() {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var now = Instant.parse("2026-11-15T00:10:00Z");
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .ownerId("owner")
            .taskId("task")
            .agentRunId("run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .remoteId("original")
            .deadline(now.plusSeconds(90))
            .taskDeadline(now.plusSeconds(1000))
            .revision(1)
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true);
    when(store.find("owner", "id")).thenReturn(Optional.of(run));
    when(store.remainingMillis("owner", "task")).thenReturn(1_000_000L);
    when(store.save(any(), eq(1L))).thenReturn(true);
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            mock(SandboxAvailability.class),
            mock(SandboxControl.class),
            Clock.fixed(now, ZoneOffset.UTC));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(2)
            .build();
    assertThat(
            runs.confirmedConnection(lease, "id", "original", "sealed", now.plusSeconds(590))
                .deadline())
        .isEqualTo(now.plusSeconds(590));
    verify(store).save(argThat(saved -> saved.deadline().equals(now.plusSeconds(590))), eq(1L));
    assertThatThrownBy(
            () ->
                runs.confirmedConnection(lease, "id", "different", "sealed", now.plusSeconds(590)))
        .isInstanceOf(RuntimeException.class);
    verify(store, times(1)).save(any(), anyLong());
  }

  @Test
  void closeRetriesIfConcurrentRenewalWinsTheRevisionRace() {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var control = mock(SandboxControl.class);
    var now = Instant.parse("2026-11-15T00:10:00Z");
    var original =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .ownerId("owner")
            .taskId("task")
            .agentRunId("run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .remoteId("original")
            .deadline(now.plusSeconds(90))
            .taskDeadline(now.plusSeconds(1000))
            .revision(1)
            .build();
    var renewed = original.toBuilder().deadline(now.plusSeconds(590)).revision(2).build();
    var state = new AtomicReference<>(original);
    var saves = new java.util.concurrent.atomic.AtomicInteger();
    when(store.find("owner", "id")).thenAnswer(ignored -> Optional.of(state.get()));
    when(store.save(any(), anyLong()))
        .thenAnswer(
            call -> {
              if (saves.getAndIncrement() == 0) {
                state.set(renewed);
                return false;
              }
              SandboxRun next = call.getArgument(0);
              if ((long) call.getArgument(1) != state.get().revision()) return false;
              state.set(next);
              return true;
            });
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            mock(SandboxAvailability.class),
            control,
            Clock.fixed(now, ZoneOffset.UTC));
    runs.requestClose("owner", "id", "session_closed");
    assertThat(state.get().status()).isEqualTo("closed");
    verify(control).kill("owner", "version", "original");
  }

  @Test
  void lateRenewalCannotPublishAfterCloseEvenWhenRemoteIgnoresInterrupt() throws Exception {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    var identity = mock(ExecutionIdentity.class);
    var control = mock(SandboxControl.class);
    var now = Instant.parse("2026-11-15T00:10:00Z");
    var original =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .ownerId("owner")
            .taskId("task")
            .agentRunId("run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .remoteId("original")
            .deadline(now.plusSeconds(90))
            .taskDeadline(now.plusSeconds(1000))
            .revision(1)
            .build();
    var state = new AtomicReference<>(original);
    when(store.find("owner", "id")).thenAnswer(ignored -> Optional.of(state.get()));
    when(store.remainingMillis("owner", "task")).thenReturn(1_000_000L);
    when(store.save(any(), anyLong()))
        .thenAnswer(
            call -> {
              SandboxRun next = call.getArgument(0);
              if ((long) call.getArgument(1) != state.get().revision()) return false;
              state.set(next);
              return true;
            });
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true);
    var entered = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var done = new java.util.concurrent.CountDownLatch(1);
    when(control.renew("owner", "version", "original", 600))
        .thenAnswer(
            call -> {
              entered.countDown();
              while (true) {
                try {
                  release.await();
                  break;
                } catch (InterruptedException ignored) {
                  /* Delayed remote response ignores interruption. */
                }
              }
              return now.plusSeconds(590);
            });
    var runs =
        new SandboxRuns(
            tasks,
            store,
            identity,
            mock(SandboxAvailability.class),
            control,
            Clock.fixed(now, ZoneOffset.UTC));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(2)
            .build();
    var scheduler =
        java.util.concurrent.Executors.newSingleThreadScheduledExecutor(
            Thread.ofVirtual().factory());
    var renewal =
        new com.donts.backend.agent.infrastructure.sandbox.SandboxLeaseRenewal(
            scheduler,
            () -> {
              try {
                runs.renewIfNeeded(lease, "id");
              } finally {
                done.countDown();
              }
            },
            error -> {},
            Duration.ofMillis(1));
    renewal.start();
    try {
      assertThat(entered.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      renewal.close();
      runs.requestClose("owner", "id", "session_closed");
      assertThat(state.get().status()).isEqualTo("closed");
      release.countDown();
      assertThat(done.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      assertThat(state.get().status()).isEqualTo("closed");
      assertThat(state.get().deadline()).isEqualTo(original.deadline());
      verify(control).kill("owner", "version", "original");
    } finally {
      release.countDown();
      renewal.close();
    }
  }
}
