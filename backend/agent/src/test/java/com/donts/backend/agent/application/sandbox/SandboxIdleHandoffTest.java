package com.donts.backend.agent.application.sandbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class SandboxIdleHandoffTest {
  private static final Instant NOW = Instant.parse("2026-12-08T12:00:00Z");
  private static final String OWNER = "owner-1";
  private static final String CONVERSATION = "conv-1";
  private static final String OLD_TASK = "task-superseded";
  private static final String NEW_TASK = "task-replacement";

  @Test
  void rejectsAndEvictsIdleSandboxWhenOriginTaskWasSuperseded() {
    SandboxRuns runs = mock(SandboxRuns.class);
    TaskFence tasks = mock(TaskFence.class);
    SandboxStore store = mock(SandboxStore.class);
    SandboxAvailability availability = mock(SandboxAvailability.class);
    SandboxControl control = mock(SandboxControl.class);
    SandboxReconciler reconciler = mock(SandboxReconciler.class);
    Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

    SandboxIdleHandoff handoff =
        new SandboxIdleHandoff(runs, tasks, store, availability, control, clock, reconciler);

    SandboxRun idle =
        SandboxRun.builder()
            .id("sandbox-idle-1")
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(OLD_TASK)
            .templateId("tpl-1")
            .credentialVersion("cred-1")
            .allowInternet(false)
            .status(SandboxRunStatus.IDLE.getCode())
            .remoteId("remote-1")
            .sealedState("sealed-1")
            .idleUntil(NOW.plusSeconds(240))
            .deadline(NOW.plusSeconds(480))
            .build();
    RunLease lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(NEW_TASK)
            .runId("run-2")
            .fencing(1L)
            .goalRevision(1L)
            .build();

    when(store.isTaskSuperseded(OWNER, OLD_TASK)).thenReturn(true);
    when(store.activeOwner(OWNER)).thenReturn(Optional.of(idle));
    when(store.template(OWNER, NEW_TASK)).thenReturn("tpl-1");
    when(availability.credentialVersion(OWNER, NEW_TASK)).thenReturn("cred-1");
    when(availability.taskAllowInternet(OWNER, NEW_TASK)).thenReturn(false);

    assertThat(handoff.canReuseIdle(idle, lease, "tpl-1", "cred-1", false)).isFalse();

    handoff.evictIncompatibleIdle(lease);
    verify(reconciler)
        .requestClose(OWNER, "sandbox-idle-1", SandboxFailureCode.IDLE_EXPIRED.getCode());
  }
}
