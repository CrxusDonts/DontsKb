package com.donts.backend.agent.infrastructure.sandbox;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.sandbox.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Mono;

class SandboxCommandWorkspaceConsistencyTest {
  @Test
  void completedLedgerIsPublishedOnlyAfterChangedWorkspaceBytesAreSaved() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    var result = fixture.remote.exec(fixture.context, "generate", 30);
    assertThat(result.stdout()).isEqualTo("generated");
    assertThat(fixture.saved.keySet()).containsExactly("before:call", "after:call");
    assertThat(fixture.saved.get("before:call")).isEqualTo("old");
    assertThat(fixture.saved.get("after:call")).isEqualTo("new");
    assertThat(fixture.current.get().exitCode()).isZero();
    assertThat(fixture.publishedWorkspace.get()).isEqualTo("new");
  }

  @Test
  void checkpointFailureBeforeDispatchDoesNotRunOrCreateUnknownCommand() throws Exception {
    var fixture = new Fixture();
    doThrow(new SandboxFailure("workspace_checkpoint_failed"))
        .when(fixture.checkpoints)
        .save(any(), any(), eq("before:call"), any());
    fixture.open();
    assertThatThrownBy(() -> fixture.remote.exec(fixture.context, "generate", 30))
        .isInstanceOf(SandboxFailure.class);
    verify(fixture.sdk, never()).exec(any(), any(), any());
    assertThat(fixture.current).hasValue(null);
    assertThatThrownBy(fixture.remote::throwIfFailed).isInstanceOf(SandboxFailure.class);
  }

  @Test
  void lostPostSnapshotCannotPublishResultOrRepeatCommand() throws Exception {
    var fixture = new Fixture();
    doThrow(new SandboxFailure("workspace_checkpoint_failed"))
        .when(fixture.checkpoints)
        .save(any(), any(), eq("after:call"), any());
    fixture.open();
    assertThatThrownBy(() -> fixture.remote.exec(fixture.context, "generate", 30))
        .isInstanceOf(SandboxFailure.class);
    assertThat(fixture.bytes).hasValue("new");
    assertThat(fixture.current.get().exitCode()).isNull();
    assertThat(fixture.current.get().state()).isEqualTo("dispatched");
    assertThatThrownBy(() -> fixture.remote.exec(fixture.context, "generate", 30))
        .isInstanceOf(SandboxFailure.class);
    assertThatThrownBy(
            () ->
                fixture.commands.begin(
                    fixture.lease, "next-run", "call", fixture.current.get().inputHash()))
        .isInstanceOf(SandboxFailure.class);
    verify(fixture.sdk, times(1)).exec(any(), any(), any());
  }

  @Test
  void checkpointFailureStaysFatalWhenRecordingThatFailureIsUnavailable() throws Exception {
    var fixture = new Fixture();
    doThrow(new SandboxFailure("workspace_checkpoint_failed"))
        .when(fixture.checkpoints)
        .save(any(), any(), eq("after:call"), any());
    doThrow(new IllegalStateException("bookkeeping unavailable"))
        .when(fixture.runs)
        .checkpointFailed(any(), any());
    fixture.open();
    assertThatThrownBy(() -> fixture.remote.exec(fixture.context, "generate", 30))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(fixture.remote::throwIfFailed).isInstanceOf(SandboxFailure.class);
    assertThat(fixture.current.get().exitCode()).isNull();
    verify(fixture.sdk, times(1)).exec(any(), any(), any());
  }

  @Test
  void nonzeroExitAlsoSnapshotsItsFileChangesBeforePublishingFailure() throws Exception {
    var fixture = new Fixture();
    when(fixture.sdk.exec(any(), any(), any()))
        .thenAnswer(
            c -> {
              fixture.bytes.set("failed-but-changed");
              throw new SandboxException.ExecException(7, "partial", "failure");
            });
    fixture.open();
    assertThatThrownBy(() -> fixture.remote.exec(fixture.context, "generate", 30))
        .isInstanceOf(SandboxException.ExecException.class);
    assertThat(fixture.saved.get("after:call")).isEqualTo("failed-but-changed");
    assertThat(fixture.current.get().exitCode()).isEqualTo(7);
  }

  @Test
  void stableFingerprintSkipsBeforeArchiveButAfterStillSnapshots() throws Exception {
    var fixture = new Fixture();
    when(fixture.transfer.fingerprint()).thenReturn("a".repeat(64));
    when(fixture.checkpoints.saveBeforeWithFingerprint(
            any(), any(), eq("before:call"), eq("a".repeat(64)), any()))
        .thenAnswer(
            c -> {
              fixture.saved.put("before:call", "reused");
              return null;
            });
    fixture.open();
    assertThat(fixture.remote.exec(fixture.context, "generate", 30).stdout())
        .isEqualTo("generated");
    assertThat(fixture.saved.get("before:call")).isEqualTo("reused");
    assertThat(fixture.saved.get("after:call")).isEqualTo("new");
    verify(fixture.transfer, times(1)).snapshot();
  }

  @Test
  void renewalFailureWaitsForInFlightCommandBeforeRecoveryDecision() throws Exception {
    var fixture = new Fixture();
    var entered = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var failureRecorded = new java.util.concurrent.CountDownLatch(1);
    when(fixture.sdk.exec(any(), any(), any()))
        .thenAnswer(
            call -> {
              entered.countDown();
              release.await();
              return new ExecResult(0, "done", "", false);
            });
    fixture.open();
    try (var pool = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var command = pool.submit(() -> fixture.remote.exec(fixture.context, "generate", 30));
      assertThat(entered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      var renewal =
          pool.submit(
              () -> {
                fixture.remote.renewalFailed(
                    new SandboxFailure("sandbox_verification_unavailable"));
                failureRecorded.countDown();
              });
      boolean completedEarly =
          failureRecorded.await(200, java.util.concurrent.TimeUnit.MILLISECONDS);
      release.countDown();
      assertThat(completedEarly).isFalse();
      command.get(5, java.util.concurrent.TimeUnit.SECONDS);
      renewal.get(5, java.util.concurrent.TimeUnit.SECONDS);
    } finally {
      release.countDown();
    }
  }

  @Test
  void idleRenewalFailureProducesFencedRecoveryCheckpointWithoutClearingFatal() throws Exception {
    var fixture = new Fixture();
    fixture.enableRecoveryFingerprint();
    fixture.open();
    clearInvocations(fixture.checkpoints);
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    fixture.remote.checkpointForRecovery("recovery:run");
    assertThat(fixture.saved.get("recovery:run")).isEqualTo("old");
    verify(fixture.checkpoints, times(2)).assertRecoverySafe(fixture.lease);
    assertThatThrownBy(fixture.remote::throwIfFailed).isInstanceOf(SandboxFailure.class);
  }

  @Test
  void recoveryRejectsUnknownCommandBeforeSnapshot() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    doThrow(new SandboxFailure("sandbox_command_unknown"))
        .when(fixture.checkpoints)
        .assertRecoverySafe(fixture.lease);
    assertThatThrownBy(() -> fixture.remote.checkpointForRecovery("recovery:run"))
        .isInstanceOf(SandboxFailure.class);
    verify(fixture.transfer, never()).snapshot();
    verify(fixture.sdk, never()).exec(any(), any(), any());
  }

  @Test
  void recoveryRechecksFenceAfterSnapshotBeforePublishing() throws Exception {
    var fixture = new Fixture();
    fixture.enableRecoveryFingerprint();
    fixture.open();
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    doNothing()
        .doThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.AGENT_LEASE_LOST))
        .when(fixture.runs)
        .authorize(fixture.lease, "sandbox");
    assertThatThrownBy(() -> fixture.remote.checkpointForRecovery("recovery:run"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThat(fixture.saved).doesNotContainKey("recovery:run");
  }

  @Test
  void renewalRecoverySavesClosesAndRestoresThroughSameFacade() throws Exception {
    var fixture = new Fixture();
    fixture.enableRecoveryFingerprint();
    var oldSession =
        new E2bRunSession(
            fixture.remote, fixture.run, fixture.runs, mock(E2bExecutionSession.class));
    var nextRun = fixture.run.toBuilder().id("sandbox-next").build();
    var nextSdk = mock(Sandbox.class);
    var nextTransfer = mock(WorkspaceFileChannel.class);
    var nextRemote =
        new FencedSandbox(
            nextSdk, fixture.lease, nextRun, fixture.runs, nextTransfer, fixture.commands);
    var nextSession =
        new E2bRunSession(nextRemote, nextRun, fixture.runs, mock(E2bExecutionSession.class));
    var thirdRun = fixture.run.toBuilder().id("sandbox-third").build();
    var thirdTransfer = mock(WorkspaceFileChannel.class);
    var thirdRemote =
        new FencedSandbox(
            mock(Sandbox.class),
            fixture.lease,
            thirdRun,
            fixture.runs,
            thirdTransfer,
            fixture.commands);
    var thirdSession =
        new E2bRunSession(thirdRemote, thirdRun, fixture.runs, mock(E2bExecutionSession.class));
    when(nextTransfer.fingerprint()).thenReturn("a".repeat(64));
    when(nextTransfer.snapshot()).thenReturn("old".getBytes(StandardCharsets.UTF_8));
    when(fixture.bridge.open(fixture.lease)).thenReturn(oldSession, nextSession, thirdSession);
    when(fixture.runs.require("owner", "sandbox-next"))
        .thenReturn(nextRun.toBuilder().status("closed").build());
    when(fixture.runs.require("owner", "sandbox"))
        .thenReturn(fixture.run.toBuilder().status("closed").build());
    when(fixture.checkpoints.restore(fixture.lease))
        .thenReturn(
            Optional.empty(),
            Optional.of(
                List.of(new WorkspaceFile("main.py", "old".getBytes(StandardCharsets.UTF_8)))),
            Optional.of(
                List.of(new WorkspaceFile("main.py", "old".getBytes(StandardCharsets.UTF_8)))));
    var execution =
        new SandboxExecution(
            fixture.bridge,
            mock(WorkspaceFiles.class),
            fixture.checkpoints,
            fixture.runs,
            mock(SandboxSkillProjector.class),
            mock(SandboxRunArchives.class),
            null,
            null,
            null,
            null,
            null);
    var demand =
        execution.demand(
            fixture.lease,
            com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
                .schemaVersion(
                    com.donts.backend.agent.application.task.dto.CapabilitySnapshot
                        .CURRENT_SCHEMA_VERSION)
                .taskId("task")
                .admissionGoalRevision(1)
                .toolNames(Set.of())
                .askToolNames(Set.of())
                .artifactKinds(Set.of())
                .mcpScopes(List.of())
                .skills(List.of())
                .executionInputs(ExecutionInputs.empty())
                .build());
    var facade = demand.materialize();
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    demand.throwIfFailed();
    assertThat(demand.materialize()).isSameAs(facade);
    assertThat(fixture.saved.get("renewal-recovery:run:sandbox")).isEqualTo("old");
    verify(fixture.bridge, times(2)).open(fixture.lease);
    verify(nextTransfer).uploadFile("main.py", "old".getBytes(StandardCharsets.UTF_8));
    nextRemote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    demand.throwIfFailed();
    assertThat(demand.materialize()).isSameAs(facade);
    assertThat(fixture.saved.get("renewal-recovery:run:sandbox-next")).isEqualTo("old");
    verify(fixture.bridge, times(3)).open(fixture.lease);
    verify(thirdTransfer).uploadFile("main.py", "old".getBytes(StandardCharsets.UTF_8));
    verify(fixture.sdk, never()).exec(any(), any(), any());
    demand.close();
  }

  @Test
  void recoveryRejectsArchiveWhoseContentsDifferFromStableScans() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    when(fixture.transfer.fingerprint()).thenReturn("a".repeat(64));
    when(fixture.checkpoints.fingerprintArchive(any())).thenReturn("b".repeat(64));
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    assertThatThrownBy(() -> fixture.remote.checkpointForRecovery("recovery:run"))
        .isInstanceOf(SandboxFailure.class);
    assertThat(fixture.saved).doesNotContainKey("recovery:run");
  }

  @Test
  void recoveryRejectsRealMixedArchiveBetweenMatchingScans() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    byte[] oldBytes = "old".getBytes(StandardCharsets.UTF_8);
    byte[] newBytes = "new".getBytes(StandardCharsets.UTF_8);
    var previous = List.of(new WorkspaceFile("one", oldBytes), new WorkspaceFile("two", oldBytes));
    String observed = WorkspaceFingerprint.of(previous);
    var output = new java.io.ByteArrayOutputStream();
    try (var tar = new org.apache.commons.compress.archivers.tar.TarArchiveOutputStream(output)) {
      for (var file :
          List.of(new WorkspaceFile("one", oldBytes), new WorkspaceFile("two", newBytes))) {
        var entry =
            new org.apache.commons.compress.archivers.tar.TarArchiveEntry(file.relativePath());
        entry.setSize(file.bytes().length);
        tar.putArchiveEntry(entry);
        tar.write(file.bytes());
        tar.closeArchiveEntry();
      }
    }
    byte[] mixed = output.toByteArray();
    var validator =
        new com.donts.backend.agent.infrastructure.sandbox.workspace.BoundedWorkspaceArchive();
    when(fixture.transfer.fingerprint()).thenReturn(observed);
    when(fixture.transfer.snapshot()).thenReturn(mixed);
    when(fixture.checkpoints.fingerprintArchive(mixed))
        .thenReturn(WorkspaceFingerprint.of(validator.unpack(mixed)));
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    assertThatThrownBy(() -> fixture.remote.checkpointForRecovery("recovery:run"))
        .isInstanceOf(SandboxFailure.class);
    assertThat(fixture.saved).doesNotContainKey("recovery:run");
  }

  @Test
  void businessFatalRemainsOriginalWhenRenewalAlsoFails() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    var original = new SandboxFailure("sandbox_deadline");
    fixture.remote.recordFatal(original);
    fixture.remote.renewalFailed(new SandboxFailure("sandbox_verification_unavailable"));
    assertThat(fixture.remote.hasRenewalFailure()).isFalse();
    assertThatThrownBy(fixture.remote::throwIfFailed).isSameAs(original);
  }

  @Test
  void invalidRenewalRequestPreservesOriginalFailureAndDoesNotRecover() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    var original = new SandboxFailure("sandbox_id_invalid");
    fixture.remote.renewalFailed(original);
    assertThat(fixture.remote.hasRenewalFailure()).isFalse();
    assertThatThrownBy(fixture.remote::throwIfFailed).isSameAs(original);
  }

  @Test
  void execTimeoutRecordsExit124AsRecoverableAndAllowsSubsequentCommands() throws Exception {
    var fixture = new Fixture();
    fixture.open();
    when(fixture.sdk.exec(any(), eq("python3 slow.py"), eq(60)))
        .thenThrow(new SandboxException.ExecTimeoutException("command exceeded 60s", 60));
    when(fixture.sdk.exec(any(), eq("python3 fast.py"), eq(180)))
        .thenReturn(new ExecResult(0, "done", "", false));

    assertThatThrownBy(() -> fixture.remote.exec(fixture.context, "python3 slow.py", null))
        .isInstanceOf(SandboxException.ExecTimeoutException.class);
    assertThat(fixture.remote.hasFatalFailure()).isFalse();
    assertThat(fixture.current.get()).isNotNull();
    assertThat(fixture.current.get().state()).isEqualTo("failed");
    assertThat(fixture.current.get().exitCode()).isEqualTo(124);
    verify(fixture.runs, never()).unknown(any(), any(), any());
    verify(fixture.runs).execution(fixture.lease, "sandbox", "failed");

    RuntimeContext retryCtx =
        RuntimeContext.builder().put(FencedSandbox.COMMAND, "call-retry").build();
    ExecResult retry = fixture.remote.exec(retryCtx, "python3 fast.py", 300);
    assertThat(retry.exitCode()).isZero();
    assertThat(retry.stdout()).isEqualTo("done");
    verify(fixture.sdk).exec(any(), eq("python3 fast.py"), eq(180));
  }

  @Test
  void conditionalSnapshotReusesUnchangedFingerprintAcrossCompletedCommands() throws Exception {
    var fixture = new Fixture();
    String fp = "b".repeat(64);
    CheckpointView savedAfterFirst =
        CheckpointView.builder()
            .id("chk-after-1")
            .ownerId("owner")
            .taskId("task")
            .sandboxRunId("sandbox")
            .goalRevision(1)
            .templateId("template")
            .temporaryObjectId("obj-1")
            .contentFingerprint(fp)
            .state("saved")
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    doReturn(savedAfterFirst)
        .when(fixture.checkpoints)
        .save(any(), any(), eq("after:call-1"), any());
    when(fixture.checkpoints.saveBeforeWithFingerprint(any(), any(), any(), eq(fp), any()))
        .thenReturn(savedAfterFirst);
    when(fixture.checkpoints.saveWithFingerprint(any(), any(), any(), eq(fp), any()))
        .thenReturn(savedAfterFirst);
    when(fixture.transfer.snapshotIfChanged(eq(fp), anyBoolean()))
        .thenReturn(new WorkspaceSnapshotOutcome(fp, null));

    fixture.open();
    RuntimeContext firstCtx = RuntimeContext.builder().put(FencedSandbox.COMMAND, "call-1").build();
    fixture.remote.exec(firstCtx, "generate", 30);
    clearInvocations(fixture.transfer);

    RuntimeContext secondCtx =
        RuntimeContext.builder().put(FencedSandbox.COMMAND, "call-2").build();
    fixture.remote.exec(secondCtx, "ls -la", 30);

    verify(fixture.transfer).snapshotIfChanged(fp, true);
    verify(fixture.transfer).snapshotIfChanged(fp, false);
    verify(fixture.transfer, never()).snapshot();
    verify(fixture.checkpoints)
        .saveBeforeWithFingerprint(
            eq(fixture.lease), eq("sandbox"), eq("before:call-2"), eq(fp), any());
    verify(fixture.checkpoints)
        .saveWithFingerprint(eq(fixture.lease), eq("sandbox"), eq("after:call-2"), eq(fp), any());
  }

  @Test
  void sandboxToolBindingsInjectDefaultTimeoutAndPropagateFatalStateBeforeSuccess() {
    Toolkit toolkit = new Toolkit();
    Map<String, Object> baseSchema =
        Map.of(
            "type",
            "object",
            "properties",
            Map.of(
                "command",
                Map.of("type", "string"),
                "timeout",
                Map.of("type", "integer", "description", "old timeout")));
    ToolBase.Builder builder =
        ToolBase.builder()
            .name("execute")
            .description("exec")
            .inputSchema(baseSchema)
            .readOnly(false)
            .concurrencySafe(false);
    AtomicReference<Object> seenTimeout = new AtomicReference<>();
    for (String toolName : AgentToolNames.SANDBOX_FILESYSTEM_NAMES) {
      if ("execute".equals(toolName)) {
        toolkit.registerTool(
            new ToolBase(builder) {
              @Override
              public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
                seenTimeout.set(parameter.getInput().get("timeout"));
                return Mono.just(ToolResultBlock.text("ok"));
              }
            });
      } else {
        ToolBase.Builder other =
            ToolBase.builder()
                .name(toolName)
                .description(toolName)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))
                .readOnly(false)
                .concurrencySafe(false);
        toolkit.registerTool(
            new ToolBase(other) {
              @Override
              public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
                return Mono.just(ToolResultBlock.text("ok"));
              }
            });
      }
    }

    AtomicReference<RuntimeException> fatalState = new AtomicReference<>();
    List<Throwable> recordedFatals = new ArrayList<>();
    SandboxToolBindings.bind(
        toolkit,
        ignored -> {},
        recordedFatals::add,
        () -> {
          if (fatalState.get() != null) {
            throw fatalState.get();
          }
        });

    AgentTool bound = toolkit.getTool("execute");
    @SuppressWarnings("unchecked")
    Map<String, Object> props = (Map<String, Object>) bound.getParameters().get("properties");
    @SuppressWarnings("unchecked")
    Map<String, Object> timeoutProp = (Map<String, Object>) props.get("timeout");
    assertThat(String.valueOf(timeoutProp.get("description"))).contains("60").contains("180");

    ToolCallParam callWithoutTimeout =
        ToolCallParam.builder()
            .toolUseBlock(ToolUseBlock.builder().id("c-1").name("execute").input(Map.of()).build())
            .input(Map.of("command", "echo ok"))
            .runtimeContext(RuntimeContext.builder().build())
            .build();
    ToolResultBlock ok = bound.callAsync(callWithoutTimeout).block();
    assertThat(ok).isNotNull();
    assertThat(ok.isSuspended()).isFalse();
    assertThat(seenTimeout.get()).isEqualTo(60);

    for (Object invalid : List.of(0, -1, 1.5, 181, "30")) {
      seenTimeout.set(null);
      ToolCallParam bad =
          ToolCallParam.builder(callWithoutTimeout)
              .input(Map.of("command", "echo ok", "timeout", invalid))
              .build();
      assertThat(bound.callAsync(bad).block().getState())
          .isEqualTo(io.agentscope.core.message.ToolResultState.ERROR);
      assertThat(seenTimeout.get()).isNull();
      assertThat(recordedFatals).isEmpty();
    }

    fatalState.set(new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN));
    assertThatThrownBy(() -> bound.callAsync(callWithoutTimeout).block())
        .isInstanceOf(SandboxFailure.class);
    assertThat(recordedFatals).hasSize(1);
  }

  private static final class Fixture {
    final RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .conversationId("conversation")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    final SandboxRun run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("sandbox")
            .ownerId("owner")
            .deadline(Instant.now().plusSeconds(600))
            .build();
    final RuntimeContext context =
        RuntimeContext.builder().put(FencedSandbox.COMMAND, "call").build();
    final Sandbox sdk = mock(Sandbox.class);
    final WorkspaceFileChannel transfer = mock(WorkspaceFileChannel.class);
    final SandboxRuns runs = mock(SandboxRuns.class);
    final WorkspaceCheckpoints checkpoints = mock(WorkspaceCheckpoints.class);
    final AtomicReference<String> bytes = new AtomicReference<>("old");
    final AtomicReference<SandboxCommand> current = new AtomicReference<>();
    final Map<String, SandboxCommand> byCall = new LinkedHashMap<>();
    final AtomicReference<String> publishedWorkspace = new AtomicReference<>();
    final Map<String, String> saved = new LinkedHashMap<>();
    final SandboxCommands commands;
    final FencedSandbox remote;
    final E2bSessionBridge bridge = mock(E2bSessionBridge.class);

    Fixture() throws Exception {
      var tasks = mock(TaskFence.class);
      when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
      var store = mock(SandboxCommandStore.class);
      when(store.find(any(), any(), anyLong(), any()))
          .thenAnswer(c -> Optional.ofNullable(byCall.get((String) c.getArgument(3))));
      doAnswer(
              c -> {
                SandboxCommand cmd = c.getArgument(2);
                byCall.put(cmd.callId(), cmd);
                current.set(cmd);
                return null;
              })
          .when(store)
          .insert(any(), any(), any());
      doAnswer(
              c -> {
                SandboxCommand cmd = c.getArgument(2);
                byCall.put(cmd.callId(), cmd);
                current.set(cmd);
                publishedWorkspace.set(saved.get("after:call"));
                return null;
              })
          .when(store)
          .save(any(), any(), any());
      commands = new SandboxCommands(tasks, store);
      when(transfer.snapshot()).thenAnswer(c -> bytes.get().getBytes(StandardCharsets.UTF_8));
      remote = new FencedSandbox(sdk, lease, run, runs, transfer, commands);
      when(sdk.exec(any(), any(), any()))
          .thenAnswer(
              c -> {
                bytes.set("new");
                return new ExecResult(0, "generated", "", false);
              });
      when(checkpoints.save(any(), any(), any(), any()))
          .thenAnswer(
              c -> {
                saved.put(
                    c.getArgument(2),
                    new String((byte[]) c.getArgument(3), StandardCharsets.UTF_8));
                return null;
              });
      var session = new E2bRunSession(remote, run, runs, mock(E2bExecutionSession.class));
      when(bridge.open(lease)).thenReturn(session);
    }

    void enableRecoveryFingerprint() throws Exception {
      when(transfer.fingerprint()).thenReturn("a".repeat(64));
      when(checkpoints.fingerprintArchive(any())).thenReturn("a".repeat(64));
    }

    void open() {
      var execution =
          new SandboxExecution(
              bridge,
              mock(WorkspaceFiles.class),
              checkpoints,
              runs,
              mock(SandboxSkillProjector.class),
              mock(SandboxRunArchives.class),
              null,
              null,
              null,
              null,
              null);
      var snapshot =
          com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
              .schemaVersion(
                  com.donts.backend.agent.application.task.dto.CapabilitySnapshot
                      .CURRENT_SCHEMA_VERSION)
              .taskId(lease.taskId())
              .admissionGoalRevision(lease.goalRevision())
              .toolNames(Set.of())
              .askToolNames(Set.of())
              .artifactKinds(Set.of())
              .mcpScopes(List.of())
              .skills(List.of())
              .executionInputs(
                  com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
              .build();
      try (var demand = execution.demand(lease, snapshot)) {
        demand.session();
      }
    }
  }
}
