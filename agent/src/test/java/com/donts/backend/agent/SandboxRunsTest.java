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
    when(availability.available()).thenReturn(true);
    when(store.options(any(), any())).thenReturn(new ExecutionInputs(List.of(), null));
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
    assertThat(runs.dispatching(lease, begun.id())).isTrue();
    assertThat(runs.dispatching(lease, begun.id())).isFalse();
    assertThat(current.get().status()).isEqualTo("unknown");
    assertThatThrownBy(() -> runs.begin(lease.toBuilder().taskId("other").runId("other").build()))
        .isInstanceOf(RuntimeException.class);
    when(control.findCreation(begun.operationId())).thenReturn(List.of());
    runs.reconcile(current.get());
    assertThat(current.get().status()).isEqualTo("unknown"); // 空目录不证明创建丢响应的实例已不存在，仍等硬deadline。
    verify(store, times(1)).insert(any());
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
    var run = SandboxRun.builder().id("run").ownerId("owner").status("closed").build();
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
    runs.requestClose("owner", "run", "session_closed");
    var saved = org.mockito.ArgumentCaptor.forClass(SandboxRun.class);
    verify(store).save(saved.capture(), eq(2L));
    assertThat(saved.getValue().outcome()).isEqualTo("sandbox_command_unknown");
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
    runs.requestClose("owner", "run", "execution_interrupted");
    var saved = org.mockito.ArgumentCaptor.forClass(SandboxRun.class);
    verify(store).save(saved.capture(), eq(2L));
    assertThat(saved.getValue().executionStatus()).isEqualTo("unknown");
  }
}
