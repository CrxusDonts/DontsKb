package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.extensions.sandbox.e2b.*;
import io.agentscope.harness.agent.sandbox.*;
import java.io.IOException;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class Sandbox204ContractTest {
  @Test
  void sdkDeleteDoesNotCountAsRemoteTerminationAndFrameworkStateHasNoToken() throws Exception {
    var underlying = mock(Sandbox.class);
    new E2bSandboxClient().delete(underlying);
    verifyNoInteractions(underlying);
    var state = new E2bSandboxState();
    state.setEnvdAccessToken("fixture-secret");
    when(underlying.getState()).thenReturn(state);
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("product-run")
            .deadline(Instant.now().plusSeconds(60))
            .build();
    var lease = ExecutionLease.builder().ownerId("owner").build();
    var runs = mock(SandboxRuns.class);
    var fenced = new FencedSandbox(underlying, lease, run, runs, mock(SandboxFileTransfer.class));
    assertThat(JsonUtils.toJson(fenced.getState())).doesNotContain("fixture-secret");
    fenced.close();
    verify(runs).requestClose("owner", "product-run", "session_closed");
    verify(underlying, never()).close();
  }

  @Test
  void authorizationFailureIsBeforeDispatchButLostCommandResponseBecomesUnknown() throws Exception {
    var underlying = mock(Sandbox.class);
    var runs = mock(SandboxRuns.class);
    var lease = ExecutionLease.builder().ownerId("owner").build();
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .deadline(Instant.now().plusSeconds(60))
            .build();
    var fenced = new FencedSandbox(underlying, lease, run, runs, mock(SandboxFileTransfer.class));
    doThrow(new IllegalStateException("revoked")).when(runs).authorize(lease, "id");
    assertThatThrownBy(() -> fenced.exec(null, "python main.py", 30))
        .isInstanceOf(IllegalStateException.class);
    verify(underlying, never()).exec(any(), any(), any());
    verify(runs, never()).unknown(any(), any(), any());
    doNothing().when(runs).authorize(lease, "id");
    when(underlying.exec(any(), any(), any())).thenThrow(new IOException("lost"));
    assertThatThrownBy(() -> fenced.exec(null, "python main.py", 30))
        .isInstanceOf(SandboxFailure.class);
    verify(runs).unknown("owner", "id", "sandbox_command_unknown");
    verify(underlying, times(1)).exec(any(), any(), any());
  }

  @Test
  void invalidOrSecretFilePathsNeverFallBackToExecTransfer() {
    var transfer = mock(SandboxFileTransfer.class);
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("id")
            .deadline(Instant.now().plusSeconds(60))
            .build();
    var fenced =
        new FencedSandbox(
            mock(Sandbox.class),
            ExecutionLease.builder().ownerId("owner").build(),
            run,
            mock(SandboxRuns.class),
            transfer);
    assertThat(fenced.supportsFileTransfer("../secret")).isTrue();
    assertThatThrownBy(() -> fenced.downloadFile("../secret")).isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> fenced.downloadFile(".env")).isInstanceOf(RuntimeException.class);
    verifyNoInteractions(transfer);
  }
}
