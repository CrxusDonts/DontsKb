package com.donts.backend.agent.infrastructure.sandbox;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.sandbox.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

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

  private static final class Fixture {
    final ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .conversationId("conversation")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .kind(TaskKind.AGENT)
            .build();
    final SandboxRun run =
        SandboxRun.builder()
            .id("sandbox")
            .ownerId("owner")
            .deadline(Instant.now().plusSeconds(600))
            .build();
    final RuntimeContext context =
        RuntimeContext.builder().put(FencedSandbox.COMMAND, "call").build();
    final Sandbox sdk = mock(Sandbox.class);
    final SandboxRuns runs = mock(SandboxRuns.class);
    final WorkspaceCheckpoints checkpoints = mock(WorkspaceCheckpoints.class);
    final AtomicReference<String> bytes = new AtomicReference<>("old");
    final AtomicReference<SandboxCommand> current = new AtomicReference<>();
    final AtomicReference<String> publishedWorkspace = new AtomicReference<>();
    final Map<String, String> saved = new LinkedHashMap<>();
    final SandboxCommands commands;
    final FencedSandbox remote;
    final E2bSessionBridge bridge = mock(E2bSessionBridge.class);

    Fixture() throws Exception {
      var tasks = mock(TaskStore.class);
      when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
      var store = mock(SandboxCommandStore.class);
      when(store.find(any(), any(), anyLong(), any()))
          .thenAnswer(c -> Optional.ofNullable(current.get()));
      doAnswer(
              c -> {
                current.set(c.getArgument(2));
                return null;
              })
          .when(store)
          .insert(any(), any(), any());
      doAnswer(
              c -> {
                current.set(c.getArgument(2));
                publishedWorkspace.set(saved.get("after:call"));
                return null;
              })
          .when(store)
          .save(any(), any(), any());
      commands = new SandboxCommands(tasks, store);
      var transfer = mock(WorkspaceFileChannel.class);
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

    void open() {
      var execution =
          new SandboxExecution(
              bridge,
              mock(WorkspaceFiles.class),
              checkpoints,
              mock(CodeArtifactTools.class),
              mock(CodeArtifacts.class),
              runs,
              mock(SandboxSkills.class),
              mock(SandboxRunArchives.class));
      execution.open(lease);
    }
  }
}
