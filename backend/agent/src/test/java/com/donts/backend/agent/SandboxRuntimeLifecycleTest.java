package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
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
}
