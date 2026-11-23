package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import java.net.SocketException;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class SandboxRuntimeLifecycleTest {
  @Test
  void encryptedStateFailureClosesTheExistingRunBeforePropagating() {
    SandboxRuns runs = mock(SandboxRuns.class);
    E2bRuntime runtime = mock(E2bRuntime.class);
    SandboxStateVault vault = mock(SandboxStateVault.class);
    ExecutionLease lease =
        ExecutionLease.builder().ownerId("owner").taskId("task").runId("run").build();
    SandboxRun previous =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("sandbox")
            .ownerId("owner")
            .status("running")
            .operationId("operation")
            .templateId("shared")
            .sealedState("invalid-state")
            .deadline(Instant.now().plusSeconds(60))
            .build();
    when(runs.begin(lease)).thenReturn(previous);
    when(vault.open("owner", "sandbox", "invalid-state"))
        .thenThrow(new IllegalStateException("sandbox_state_open_failed"));
    E2bSessionBridge bridge =
        new E2bSessionBridge(
            runtime, runs, mock(SandboxStore.class), vault, mock(SandboxCommands.class));
    assertThatThrownBy(() -> bridge.open(lease)).isInstanceOf(RuntimeException.class);
    verify(runs).requestClose("owner", "sandbox", "sandbox_start_unconfirmed");
    verifyNoInteractions(runtime);
  }

  @Test
  void preSendSocketExceptionClosesBeforeDispatchAndRetriesCleanly() throws Exception {
    SandboxRuns runs = mock(SandboxRuns.class);
    E2bRuntime runtime = mock(E2bRuntime.class);
    SandboxStateVault vault = mock(SandboxStateVault.class);
    ExecutionLease lease =
        ExecutionLease.builder().ownerId("owner").taskId("task").runId("run").build();
    Instant deadline = Instant.now().plusSeconds(300);
    SandboxRun firstRun = creatingRun("run-1", "op-1", deadline);
    SandboxRun secondRun = creatingRun("run-2", "op-2", deadline);
    when(runs.begin(lease)).thenReturn(firstRun, secondRun);
    when(runs.dispatching(lease, "run-1")).thenReturn(true);
    when(runs.dispatching(lease, "run-2")).thenReturn(true);
    when(runs.closeBeforeDispatch("owner", "run-1", "sandbox_start_unconfirmed")).thenReturn(true);

    E2bExecutionSession failedSession = mock(E2bExecutionSession.class);
    when(failedSession.creationRequestSent()).thenReturn(false);
    when(failedSession.transportPhase()).thenReturn("failed:tls_handshake");
    doThrow(new SocketException("Connection reset")).when(failedSession).start();

    E2bExecutionSession okSession = readySession("remote-2", deadline);
    when(runtime.prepare(any())).thenReturn(failedSession, okSession);
    when(vault.seal("owner", "run-2", "sdk-state")).thenReturn("sealed-2");
    SandboxRun confirmed =
        secondRun.toBuilder()
            .remoteId("remote-2")
            .sealedState("sealed-2")
            .status("unknown")
            .revision(2)
            .build();
    when(runs.confirmedConnection(eq(lease), eq("run-2"), eq("remote-2"), eq("sealed-2"), any()))
        .thenReturn(confirmed);

    E2bSessionBridge bridge =
        new E2bSessionBridge(
            runtime, runs, mock(SandboxStore.class), vault, mock(SandboxCommands.class));
    E2bRunSession opened = bridge.open(lease);
    assertThat(opened.getRun().id()).isEqualTo("run-2");
    assertThat(opened.getRun().status()).isEqualTo("running");
    verify(runs).closeBeforeDispatch("owner", "run-1", "sandbox_start_unconfirmed");
    verify(runs, never()).settleAndClose(any(), any(), any());
    verify(okSession, times(1)).verifiedEndAt();
    verify(runs, times(1))
        .confirmedConnection(eq(lease), eq("run-2"), eq("remote-2"), eq("sealed-2"), any());
    verify(runs, times(1)).running(lease, "run-2");
  }

  @Test
  void postSendSocketExceptionRetriesOnlyWhenSettleAndCloseConfirmsClosed() throws Exception {
    ExecutionLease lease =
        ExecutionLease.builder().ownerId("owner").taskId("task").runId("run").build();
    Instant deadline = Instant.now().plusSeconds(300);

    // Case 1: settleAndClose confirms closed -> retries and succeeds on second attempt
    SandboxRuns runsRetry = mock(SandboxRuns.class);
    E2bRuntime runtimeRetry = mock(E2bRuntime.class);
    SandboxStateVault vaultRetry = mock(SandboxStateVault.class);
    SandboxRun run1 = creatingRun("run-1", "op-1", deadline);
    SandboxRun run2 = creatingRun("run-2", "op-2", deadline);
    when(runsRetry.begin(lease)).thenReturn(run1, run2);
    when(runsRetry.dispatching(eq(lease), anyString())).thenReturn(true);
    when(runsRetry.settleAndClose("owner", "run-1", "sandbox_start_unconfirmed")).thenReturn(true);
    E2bExecutionSession lostResponse = mock(E2bExecutionSession.class);
    when(lostResponse.creationRequestSent()).thenReturn(true);
    when(lostResponse.transportPhase()).thenReturn("failed:response_headers");
    doThrow(new SocketException("Connection reset")).when(lostResponse).start();
    E2bExecutionSession okSession = readySession("remote-2", deadline);
    when(runtimeRetry.prepare(any())).thenReturn(lostResponse, okSession);
    when(vaultRetry.seal("owner", "run-2", "sdk-state")).thenReturn("sealed-2");
    when(runsRetry.confirmedConnection(
            eq(lease), eq("run-2"), eq("remote-2"), eq("sealed-2"), any()))
        .thenReturn(run2.toBuilder().remoteId("remote-2").sealedState("sealed-2").build());

    E2bSessionBridge retryBridge =
        new E2bSessionBridge(
            runtimeRetry,
            runsRetry,
            mock(SandboxStore.class),
            vaultRetry,
            mock(SandboxCommands.class));
    assertThat(retryBridge.open(lease).getRun().id()).isEqualTo("run-2");
    verify(runsRetry).settleAndClose("owner", "run-1", "sandbox_start_unconfirmed");

    // Case 2: settleAndClose returns false -> no retry, fails with sandbox_start_unconfirmed
    SandboxRuns runsUnsettled = mock(SandboxRuns.class);
    E2bRuntime runtimeUnsettled = mock(E2bRuntime.class);
    when(runsUnsettled.begin(lease)).thenReturn(run1);
    when(runsUnsettled.dispatching(lease, "run-1")).thenReturn(true);
    when(runsUnsettled.settleAndClose("owner", "run-1", "sandbox_start_unconfirmed"))
        .thenReturn(false);
    when(runtimeUnsettled.prepare(any())).thenReturn(lostResponse);

    E2bSessionBridge unsettledBridge =
        new E2bSessionBridge(
            runtimeUnsettled,
            runsUnsettled,
            mock(SandboxStore.class),
            mock(SandboxStateVault.class),
            mock(SandboxCommands.class));
    assertThatThrownBy(() -> unsettledBridge.open(lease))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            failure -> assertThat(failure.getCode()).isEqualTo("sandbox_start_unconfirmed"));
    verify(runsUnsettled, times(1)).begin(lease);
  }

  @Test
  void failedIdleHandoffSettlesOldSessionAndRetriesWithFreshSandbox() throws Exception {
    SandboxRuns runs = mock(SandboxRuns.class);
    E2bRuntime runtime = mock(E2bRuntime.class);
    SandboxStateVault vault = mock(SandboxStateVault.class);
    ExecutionLease lease =
        ExecutionLease.builder().ownerId("owner").taskId("task").runId("run").build();
    Instant deadline = Instant.now().plusSeconds(300);

    SandboxRun handoffRun =
        SandboxRun.builder()
            .id("handoff-1")
            .ownerId("owner")
            .credentialVersion("version")
            .templateId("shared")
            .operationId("op-warm")
            .status("running")
            .remoteId("warm-1")
            .reusedFromRunId("old-idle")
            .sealedState("sealed-old")
            .deadline(deadline)
            .build();
    SandboxRun freshRun = creatingRun("fresh-2", "op-fresh", deadline);
    when(runs.begin(lease)).thenReturn(handoffRun, freshRun);
    when(runs.dispatching(lease, "fresh-2")).thenReturn(true);
    when(vault.open("owner", "old-idle", "sealed-old")).thenReturn("plain-old");
    when(runs.settleAndClose("owner", "handoff-1", "sandbox_start_unconfirmed")).thenReturn(true);

    E2bExecutionSession warmFailed = mock(E2bExecutionSession.class);
    when(warmFailed.remoteId()).thenReturn("warm-1");
    when(warmFailed.creationRequestSent()).thenReturn(false);
    when(warmFailed.transportPhase()).thenReturn("failed:response_headers");
    doThrow(new IllegalStateException("warm sandbox missing")).when(warmFailed).start();

    E2bExecutionSession freshOk = readySession("remote-fresh", deadline);
    when(runtime.prepare(any())).thenReturn(warmFailed, freshOk);
    when(vault.seal("owner", "fresh-2", "sdk-state")).thenReturn("sealed-fresh");
    when(runs.confirmedConnection(
            eq(lease), eq("fresh-2"), eq("remote-fresh"), eq("sealed-fresh"), any()))
        .thenReturn(
            freshRun.toBuilder().remoteId("remote-fresh").sealedState("sealed-fresh").build());

    E2bSessionBridge bridge =
        new E2bSessionBridge(
            runtime, runs, mock(SandboxStore.class), vault, mock(SandboxCommands.class));
    E2bRunSession opened = bridge.open(lease);
    assertThat(opened.getRun().id()).isEqualTo("fresh-2");
    assertThat(opened.isReused()).isFalse();
    verify(runs).settleAndClose("owner", "handoff-1", "sandbox_start_unconfirmed");
    verify(runs, never()).created(eq(handoffRun), anyString(), any());
    verify(freshOk, times(1)).verifiedEndAt();
    verify(runs, times(1))
        .confirmedConnection(
            eq(lease), eq("fresh-2"), eq("remote-fresh"), eq("sealed-fresh"), any());
  }

  private static SandboxRun creatingRun(String id, String operationId, Instant deadline) {
    return SandboxRun.builder()
        .id(id)
        .ownerId("owner")
        .credentialVersion("version")
        .templateId("shared")
        .operationId(operationId)
        .status("creating")
        .deadline(deadline)
        .build();
  }

  private static E2bExecutionSession readySession(String remoteId, Instant deadline)
      throws Exception {
    E2bExecutionSession session = mock(E2bExecutionSession.class);
    Sandbox sandbox = mock(Sandbox.class);
    Sandbox admin = mock(Sandbox.class);
    when(admin.exec(any(), anyString(), anyInt())).thenReturn(new ExecResult(0, "", "", false));
    when(session.remoteId()).thenReturn(remoteId);
    when(session.serializeState()).thenReturn("sdk-state");
    when(session.verifiedEndAt()).thenReturn(deadline);
    when(session.projector()).thenReturn(admin);
    when(session.getSandbox()).thenReturn(sandbox);
    when(session.creationRequestSent()).thenReturn(true);
    when(session.transportPhase()).thenReturn("completed");
    return session;
  }
}
