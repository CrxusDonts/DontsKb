package com.donts.backend.agent.infrastructure.sandbox;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.sandbox.workspace.BoundedWorkspaceArchive;
import com.donts.backend.asset.api.*;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.sandbox.*;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.apache.commons.compress.archivers.tar.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class SandboxWorkspaceRecoveryTest {
  @Test
  void completedCommandRestoresActualGeneratedBytesAcrossRunsWithoutReexecuting() throws Exception {
    var f = new Fixture();
    f.currentBytes.set("old");
    when(f.sdk.exec(any(), any(), any()))
        .thenAnswer(
            c -> {
              f.currentBytes.set("generated-file");
              return new ExecResult(0, "original-stdout", "", false);
            });
    var first = f.remote(f.lease, "sandbox", f.sdk, f.currentBytes);
    first.exec(f.context, "generate", 30);
    assertThat(f.command.get().exitCode()).isZero();
    // 模拟回合末统一增量 Checkpoint 保存生成的文件字节。
    f.checkpoints.save(f.lease, "sandbox", "turn:1", first.checkpoint());
    var next = f.lease.toBuilder().runId("next-agent-run").fencing(2).build();
    var restored = f.checkpoints.restore(next).orElseThrow();
    assertThat(restored).hasSize(1);
    assertThat(restored.getFirst().relativePath()).isEqualTo("result.txt");
    assertThat(new String(restored.getFirst().bytes(), StandardCharsets.UTF_8))
        .isEqualTo("generated-file");
    var nextBytes =
        new AtomicReference<>(new String(restored.getFirst().bytes(), StandardCharsets.UTF_8));
    var nextSdk = mock(Sandbox.class);
    var replay = f.remote(next, "new-sandbox", nextSdk, nextBytes).exec(f.context, "generate", 30);
    assertThat(replay.stdout()).isEqualTo("original-stdout");
    assertThat(nextBytes).hasValue("generated-file");
    verify(f.sdk, times(1)).exec(any(), any(), any());
    verify(nextSdk, never()).exec(any(), any(), any());
  }

  @Test
  void resultRecordedBeforePostSnapshotBlocksInsteadOfRestoringPreCommandBytes() throws Exception {
    var f = new Fixture();
    f.checkpoints.save(f.lease, "sandbox", "before:call", f.archive("old"));
    f.command.set(
        SandboxCommand.builder()
            .callId("call")
            .inputHash("hash")
            .state("succeeded")
            .exitCode(0)
            .stdout("already-recorded")
            .stderr("")
            .build());
    assertThatThrownBy(() -> f.checkpoints.restore(f.lease))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            e -> assertThat(e.getCode()).isEqualTo("workspace_checkpoint_unavailable"));
    verify(f.assets, never()).readTemporary(any(), any());
    verifyNoInteractions(f.sdk);
  }

  @Test
  void dispatchedCommandStillBlocksWhenPostSnapshotWasSavedButResultWasNot() throws Exception {
    var f = new Fixture();
    f.command.set(
        SandboxCommand.builder().callId("call").inputHash("hash").state("dispatched").build());
    f.checkpoints.save(f.lease, "sandbox", "after:call", f.archive("generated"));
    assertThatThrownBy(() -> f.checkpoints.restore(f.lease))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            e -> assertThat(e.getCode()).isEqualTo("sandbox_command_unknown"));
    verify(f.assets, never()).readTemporary(any(), any());
  }

  @Test
  void completedCommandWithoutAnySnapshotIsNeverTreatedAsAnEmptyWorkspace() {
    var f = new Fixture();
    f.command.set(
        SandboxCommand.builder()
            .callId("call")
            .inputHash("hash")
            .state("succeeded")
            .exitCode(0)
            .stdout("already-recorded")
            .build());
    assertThatThrownBy(() -> f.checkpoints.restore(f.lease)).isInstanceOf(SandboxFailure.class);
  }

  @Test
  void snapshotOlderThanCommandPostSnapshotCannotAuthorizeReplay() throws Exception {
    var f = new Fixture();
    f.checkpoints.save(f.lease, "sandbox", "before:call", f.archive("old"));
    var before = f.latest.get();
    f.checkpoints.save(f.lease, "sandbox", "after:call", f.archive("new"));
    f.latest.set(before);
    f.command.set(
        SandboxCommand.builder()
            .callId("call")
            .inputHash("hash")
            .state("succeeded")
            .exitCode(0)
            .stdout("already-recorded")
            .build());
    assertThatThrownBy(() -> f.checkpoints.restore(f.lease)).isInstanceOf(SandboxFailure.class);
    assertThatThrownBy(() -> f.checkpoints.requireCommandCheckpoint(f.lease, "call"))
        .isInstanceOf(SandboxFailure.class);
  }

  @Test
  void moreThanEightyKnownCommandsWithPostSnapshotsRemainRecoverable() throws Exception {
    var f = new Fixture();
    var completed = new ArrayList<SandboxCommand>();
    for (int i = 0; i < 81; i++) {
      String call = "call-" + i;
      f.checkpoints.save(f.lease, "sandbox", "after:" + call, f.archive("file-" + i));
      completed.add(
          SandboxCommand.builder()
              .callId(call)
              .inputHash("hash-" + i)
              .state("succeeded")
              .exitCode(0)
              .stdout("output-" + i)
              .build());
    }
    when(f.commandStore.goal(any(), any(), anyLong(), anyInt()))
        .thenAnswer(
            c -> {
              int offset = c.getArgument(3);
              return completed.subList(
                  Math.min(offset, completed.size()), Math.min(offset + 80, completed.size()));
            });
    var restored = f.checkpoints.restore(f.lease).orElseThrow();
    assertThat(new String(restored.getFirst().bytes(), StandardCharsets.UTF_8))
        .isEqualTo("file-80");
    verify(f.commandStore).goal(f.lease.ownerId(), f.lease.taskId(), 1, 80);
    verifyNoInteractions(f.sdk);
  }

  private static final class Fixture {
    final RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("10000000-0000-0000-0000-000000000001")
            .conversationId("10000000-0000-0000-0000-000000000002")
            .runId("agent-run")
            .goalRevision(1)
            .fencing(1)
            .build();
    final RuntimeContext context =
        RuntimeContext.builder().put(FencedSandbox.COMMAND, "call").build();
    final Sandbox sdk = mock(Sandbox.class);
    final SandboxRuns runs = mock(SandboxRuns.class);
    final AssetMaintenanceApi assets = mock(AssetMaintenanceApi.class);
    final SandboxCommandStore commandStore = mock(SandboxCommandStore.class);
    final AtomicReference<SandboxCommand> command = new AtomicReference<>();
    final AtomicReference<CheckpointView> latest = new AtomicReference<>();
    final AtomicReference<String> currentBytes = new AtomicReference<>("old");
    final Map<String, CheckpointView> metadata = new LinkedHashMap<>();
    final Map<String, byte[]> objects = new HashMap<>();
    final WorkspaceCheckpoints checkpoints;
    final SandboxCommands commands;

    Fixture() {
      var tasks = mock(TaskFence.class);
      when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
      var sandboxes = mock(SandboxStore.class);
      var run =
          new AtomicReference<>(
              SandboxRun.builder()
                  .credentialVersion("version")
                  .id("sandbox")
                  .ownerId("owner")
                  .agentRunId(lease.runId())
                  .goalRevision(1)
                  .fencing(1)
                  .status("running")
                  .templateId("fixed")
                  .revision(1)
                  .build());
      when(sandboxes.find("owner", "sandbox")).thenAnswer(c -> Optional.of(run.get()));
      when(sandboxes.template("owner", lease.taskId())).thenReturn("fixed");
      when(sandboxes.save(any(), anyLong()))
          .thenAnswer(
              c -> {
                run.set(c.getArgument(0));
                return true;
              });
      var store = mock(CheckpointStore.class);
      when(store.operation(any(), any(), any()))
          .thenAnswer(c -> Optional.ofNullable(metadata.get(c.getArgument(2))));
      when(store.latest(any(), any(), anyLong()))
          .thenAnswer(c -> Optional.ofNullable(latest.get()));
      doAnswer(
              c -> {
                var v = (CheckpointView) c.getArgument(0);
                metadata.put(v.operationId(), v);
                return null;
              })
          .when(store)
          .insert(any());
      doAnswer(
              c -> {
                var v = (CheckpointView) c.getArgument(0);
                metadata.put(v.operationId(), v);
                if (v.state().equals("saved")) latest.set(v);
                return null;
              })
          .when(store)
          .save(any());
      when(assets.putTemporary(any(), any(), any(), any(), any(), any()))
          .thenAnswer(
              c -> {
                var bytes = (byte[]) c.getArgument(5);
                String id = c.getArgument(1);
                objects.put(id, bytes.clone());
                return new TemporaryAssetView(
                    id,
                    "stored",
                    bytes.length,
                    ContentDigests.sha256(bytes),
                    Instant.now().plusSeconds(600));
              });
      when(assets.readTemporary(any(), any()))
          .thenAnswer(c -> new AssetApi.AssetDownload(null, objects.get(c.getArgument(1))));
      when(commandStore.goal(any(), any(), anyLong(), anyInt()))
          .thenAnswer(
              c ->
                  command.get() == null || (int) c.getArgument(3) > 0
                      ? List.of()
                      : List.of(command.get()));
      when(commandStore.find(any(), any(), anyLong(), any()))
          .thenAnswer(c -> Optional.ofNullable(command.get()));
      doAnswer(
              c -> {
                command.set(c.getArgument(2));
                return null;
              })
          .when(commandStore)
          .insert(any(), any(), any());
      doAnswer(
              c -> {
                command.set(c.getArgument(2));
                return null;
              })
          .when(commandStore)
          .save(any(), any(), any());
      var beans = new StaticListableBeanFactory();
      beans.addBean("assets", assets);
      checkpoints =
          new WorkspaceCheckpoints(
              tasks,
              mock(ExecutionHistoryStore.class),
              sandboxes,
              store,
              beans.getBeanProvider(AssetMaintenanceApi.class),
              new BoundedWorkspaceArchive(),
              Clock.systemUTC(),
              commandStore);
      commands = new SandboxCommands(tasks, commandStore);
    }

    FencedSandbox remote(RunLease lease, String id, Sandbox sdk, AtomicReference<String> bytes)
        throws Exception {
      var transfer = mock(WorkspaceFileChannel.class);
      when(transfer.snapshot()).thenAnswer(c -> archive(bytes.get()));
      var remote =
          new FencedSandbox(
              sdk,
              lease,
              SandboxRun.builder()
                  .credentialVersion("version")
                  .id(id)
                  .deadline(Instant.now().plusSeconds(600))
                  .build(),
              runs,
              transfer,
              commands);
      remote.bindCheckpoints(checkpoints);
      return remote;
    }

    byte[] archive(String text) throws Exception {
      byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
      var out = new ByteArrayOutputStream();
      try (var tar = new TarArchiveOutputStream(out)) {
        var entry = new TarArchiveEntry("result.txt");
        entry.setSize(bytes.length);
        tar.putArchiveEntry(entry);
        tar.write(bytes);
        tar.closeArchiveEntry();
      }
      return out.toByteArray();
    }
  }
}
