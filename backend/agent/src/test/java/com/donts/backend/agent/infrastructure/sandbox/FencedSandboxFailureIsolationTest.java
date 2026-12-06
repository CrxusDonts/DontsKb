package com.donts.backend.agent.infrastructure.sandbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;

import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxException;
import io.agentscope.harness.agent.sandbox.SandboxFileTransfer;
import java.time.Instant;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

class FencedSandboxFailureIsolationTest {
  private static FencedSandbox fencedSandbox() {
    RunLease lease = RunLease.builder().ownerId("owner-1").taskId("task-1").runId("run-1").build();
    SandboxRun run =
        SandboxRun.builder()
            .id("sandbox-1")
            .ownerId("owner-1")
            .credentialVersion("version")
            .templateId("tpl-1")
            .deadline(Instant.now().plusSeconds(600))
            .build();
    return new FencedSandbox(
        mock(Sandbox.class), lease, run, mock(SandboxRuns.class), mock(SandboxFileTransfer.class));
  }

  static Stream<RuntimeException> genuineFatalFailures() {
    return Stream.of(
        new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE),
        new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN),
        new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH),
        new BusinessException(ErrorCode.AGENT_LEASE_LOST),
        new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED),
        new CancellationException("task cancelled"));
  }

  @Test
  void nonFatalProgramAndExecFailuresNeverPoisonHealthySandbox() throws Exception {
    FencedSandbox fenced = spy(fencedSandbox());
    SandboxFailure programFailure =
        new SandboxFailure(
            SandboxFailureCode.SANDBOX_PROGRAM_FAILED,
            new SandboxException.ExecException(1, "", "Cannot find module 'playwright'"));

    assertThatThrownBy(
            () ->
                fenced.runUnderIoGate(
                    () -> {
                      throw programFailure;
                    }))
        .isSameAs(programFailure);
    assertThat(fenced.hasFatalFailure()).isFalse();
    assertThatCode(fenced::throwIfFailed).doesNotThrowAnyException();
    verify(fenced, never()).recordFatal(programFailure);

    SandboxException.ExecException execFailure =
        new SandboxException.ExecException(2, "", "syntax error");
    assertThatThrownBy(
            () ->
                fenced.runUnderIoGate(
                    () -> {
                      throw execFailure;
                    }))
        .isSameAs(execFailure);
    assertThat(fenced.hasFatalFailure()).isFalse();
    verify(fenced, never()).recordFatal(execFailure);

    // Direct call with SANDBOX_PROGRAM_FAILED also must never latch fatal state.
    fenced.recordFatal(new SandboxFailure(SandboxFailureCode.SANDBOX_PROGRAM_FAILED));
    assertThat(fenced.hasFatalFailure()).isFalse();

    String subsequent = fenced.runUnderIoGate(() -> "still-healthy");
    assertThat(subsequent).isEqualTo("still-healthy");
  }

  @ParameterizedTest
  @MethodSource("genuineFatalFailures")
  void genuineFatalFailuresStillLatchAndBlockSubsequentCalls(RuntimeException fatal) {
    FencedSandbox fenced = fencedSandbox();
    assertThatThrownBy(
            () ->
                fenced.runUnderIoGate(
                    () -> {
                      throw fatal;
                    }))
        .isSameAs(fatal);

    assertThat(fenced.hasFatalFailure()).isTrue();
    assertThatThrownBy(fenced::throwIfFailed).isSameAs(fatal);

    AtomicBoolean invoked = new AtomicBoolean(false);
    assertThatThrownBy(
            () ->
                fenced.runUnderIoGate(
                    () -> {
                      invoked.set(true);
                      return "unreachable";
                    }))
        .isSameAs(fatal);
    assertThat(invoked).isFalse();
  }
}
