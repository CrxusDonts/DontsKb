package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.*;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class CheckpointReuseTest {
  @SuppressWarnings("unchecked")
  @Test
  void unchangedBeforeCreatesNewLogicalCheckpointWithoutAnotherUpload() throws Exception {
    var tasks = mock(TaskFence.class);
    var sandboxes = mock(SandboxStore.class);
    var store = mock(CheckpointStore.class);
    var assets = (ObjectProvider<AssetMaintenanceApi>) mock(ObjectProvider.class);
    var api = mock(AssetMaintenanceApi.class);
    var archives = mock(WorkspaceArchives.class);
    var commands = mock(SandboxCommandStore.class);
    var now = Instant.parse("2026-11-15T00:00:00Z");
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("22222222-2222-2222-2222-222222222222")
            .taskId("11111111-1111-1111-1111-111111111111")
            .runId("agent-run")
            .goalRevision(1)
            .fencing(2)
            .build();
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("sandbox-run")
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .agentRunId("agent-run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .templateId("template")
            .revision(1)
            .build();
    byte[] previous = {1, 2, 3};
    byte[] fresh = {4, 5, 6};
    var file = new WorkspaceFile("a.txt", new byte[] {8});
    var old =
        CheckpointView.builder()
            .id("old")
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .sandboxRunId("sandbox-run")
            .goalRevision(1)
            .templateId("template")
            .temporaryObjectId("object")
            .sha256(ContentDigests.sha256(previous))
            .size(previous.length)
            .state("saved")
            .expiresAt(now.plusSeconds(100))
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(sandboxes.find("owner", "sandbox-run")).thenReturn(Optional.of(run));
    when(sandboxes.save(any(), eq(1L))).thenReturn(true);
    when(store.latest("owner", "11111111-1111-1111-1111-111111111111", 1))
        .thenReturn(Optional.of(old));
    when(store.operation(anyString(), anyString(), anyString())).thenReturn(Optional.empty());
    when(assets.getIfAvailable()).thenReturn(api);
    when(api.readTemporary("owner", "object"))
        .thenReturn(new AssetApi.AssetDownload(null, previous));
    when(archives.unpack(previous)).thenReturn(List.of(file));
    when(archives.unpack(fresh)).thenReturn(List.of(file));
    var service =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            sandboxes,
            store,
            assets,
            archives,
            Clock.fixed(now, ZoneOffset.UTC),
            commands);
    var fingerprint =
        com.donts.backend.agent.application.sandbox.WorkspaceFingerprint.of(List.of(file));
    var builder = old.toBuilder();
    builder.getClass().getMethod("contentFingerprint", String.class).invoke(builder, fingerprint);
    old = builder.build();
    when(store.latest("owner", "11111111-1111-1111-1111-111111111111", 1))
        .thenReturn(Optional.of(old));
    var archiveCalls = new java.util.concurrent.atomic.AtomicInteger();
    java.util.function.Supplier<byte[]> snapshot =
        () -> {
          archiveCalls.incrementAndGet();
          return fresh;
        };
    CheckpointView saved =
        (CheckpointView)
            WorkspaceCheckpoints.class
                .getMethod(
                    "saveBeforeWithFingerprint",
                    RunLease.class,
                    String.class,
                    String.class,
                    String.class,
                    java.util.function.Supplier.class)
                .invoke(service, lease, "sandbox-run", "before:call", fingerprint, snapshot);
    assertThat(archiveCalls).hasValue(0);
    assertThat(saved.id()).isNotEqualTo("old");
    assertThat(saved.temporaryObjectId()).isEqualTo("object");
    assertThat(saved.sha256()).isEqualTo(old.sha256());
    verify(store).insert(any());
    verify(api, never())
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any());

    when(api.putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any()))
        .thenAnswer(
            call -> {
              byte[] bytes = call.getArgument(5);
              return new TemporaryAssetView(
                  UUID.randomUUID().toString(),
                  "stored",
                  bytes.length,
                  ContentDigests.sha256(bytes),
                  now.plusSeconds(100));
            });
    byte[] changed = {7, 8, 9};
    var changedFiles = List.of(new WorkspaceFile("a.txt", new byte[] {9}));
    when(archives.unpack(changed)).thenReturn(changedFiles);
    var changedFp =
        com.donts.backend.agent.application.sandbox.WorkspaceFingerprint.of(changedFiles);
    service.saveBeforeWithFingerprint(
        lease, "sandbox-run", "before:changed", changedFp, () -> changed);
    verify(api, times(1))
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any());

    when(commands.run("owner", "sandbox-run"))
        .thenReturn(List.of(SandboxCommand.builder().state("unknown").build()));
    service.saveBeforeWithFingerprint(
        lease, "sandbox-run", "before:unknown", fingerprint, () -> fresh);
    verify(api, times(2))
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any());

    when(commands.run("owner", "sandbox-run")).thenReturn(List.of());
    when(store.latest("owner", "11111111-1111-1111-1111-111111111111", 1))
        .thenReturn(Optional.of(old.toBuilder().sandboxRunId("other-instance").build()));
    service.saveBeforeWithFingerprint(
        lease, "sandbox-run", "before:other", fingerprint, () -> fresh);
    verify(api, times(3))
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any());

    when(store.latest("owner", "11111111-1111-1111-1111-111111111111", 1))
        .thenReturn(Optional.of(old.toBuilder().expiresAt(now).build()));
    service.saveBeforeWithFingerprint(
        lease, "sandbox-run", "before:expired", fingerprint, () -> fresh);
    verify(api, times(4))
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any());

    service.save(lease, "sandbox-run", "after:call", fresh);
    verify(api, times(5))
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any());
  }

  @SuppressWarnings("unchecked")
  @Test
  void saveWithFingerprintReusesAcrossCompletedCommandsWithoutReadingTemporaryBytes()
      throws Exception {
    var tasks = mock(TaskFence.class);
    var sandboxes = mock(SandboxStore.class);
    var store = mock(CheckpointStore.class);
    var assets = (ObjectProvider<AssetMaintenanceApi>) mock(ObjectProvider.class);
    var api = mock(AssetMaintenanceApi.class);
    var archives = mock(WorkspaceArchives.class);
    var commands = mock(SandboxCommandStore.class);
    var now = Instant.parse("2026-11-15T00:00:00Z");
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("22222222-2222-2222-2222-222222222222")
            .taskId("11111111-1111-1111-1111-111111111111")
            .runId("agent-run")
            .goalRevision(1)
            .fencing(2)
            .build();
    var run =
        SandboxRun.builder()
            .credentialVersion("version")
            .id("sandbox-run")
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .agentRunId("agent-run")
            .goalRevision(1)
            .fencing(2)
            .status("running")
            .templateId("template")
            .revision(1)
            .build();
    byte[] fresh = {4, 5, 6};
    String fingerprint = "c".repeat(64);
    var prior =
        CheckpointView.builder()
            .id("chk-1")
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .sandboxRunId("sandbox-run")
            .goalRevision(1)
            .templateId("template")
            .temporaryObjectId("obj-1")
            .sha256(ContentDigests.sha256(fresh))
            .contentFingerprint(fingerprint)
            .size(fresh.length)
            .state("saved")
            .expiresAt(now.plusSeconds(120))
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(sandboxes.find("owner", "sandbox-run")).thenReturn(Optional.of(run));
    when(sandboxes.save(any(), eq(1L))).thenReturn(true);
    when(store.latest("owner", "11111111-1111-1111-1111-111111111111", 1))
        .thenReturn(Optional.of(prior));
    when(store.operation(anyString(), anyString(), anyString())).thenReturn(Optional.empty());
    when(assets.getIfAvailable()).thenReturn(api);
    when(api.putTemporary(anyString(), anyString(), any(), anyString(), anyString(), any()))
        .thenAnswer(
            call -> {
              byte[] bytes = call.getArgument(5);
              return new TemporaryAssetView(
                  UUID.randomUUID().toString(),
                  "stored",
                  bytes.length,
                  ContentDigests.sha256(bytes),
                  now.plusSeconds(120));
            });

    var service =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            sandboxes,
            store,
            assets,
            archives,
            Clock.fixed(now, ZoneOffset.UTC),
            commands);

    // Completed succeeded/failed (including timed-out exit 124) commands allow reuse without S3
    // read
    when(commands.run("owner", "sandbox-run"))
        .thenReturn(
            List.of(
                SandboxCommand.builder().callId("call-1").state("succeeded").exitCode(0).build(),
                SandboxCommand.builder().callId("call-2").state("failed").exitCode(124).build()));
    var snapshotCalls = new java.util.concurrent.atomic.AtomicInteger();
    Supplier<byte[]> snapshot =
        () -> {
          snapshotCalls.incrementAndGet();
          return fresh;
        };

    CheckpointView paused =
        service.saveWithFingerprint(lease, "sandbox-run", "pause:agent-run", fingerprint, snapshot);
    assertThat(paused.temporaryObjectId()).isEqualTo("obj-1");
    assertThat(paused.contentFingerprint()).isEqualTo(fingerprint);
    assertThat(snapshotCalls).hasValue(0);
    verify(api, never()).readTemporary(anyString(), anyString());

    // after:<callId> skips its own in-flight dispatched record and reuses prior fingerprint
    when(commands.run("owner", "sandbox-run"))
        .thenReturn(
            List.of(
                SandboxCommand.builder().callId("call-1").state("succeeded").exitCode(0).build(),
                SandboxCommand.builder().callId("call-3").state("dispatched").build()));
    CheckpointView afterCall3 =
        service.saveWithFingerprint(lease, "sandbox-run", "after:call-3", fingerprint, snapshot);
    assertThat(afterCall3.temporaryObjectId()).isEqualTo("obj-1");
    assertThat(snapshotCalls).hasValue(0);

    // Another command still dispatched or unknown blocks reuse for before:/pause:
    CheckpointView beforeBlocked =
        service.saveWithFingerprint(lease, "sandbox-run", "before:call-4", fingerprint, snapshot);
    assertThat(snapshotCalls).hasValue(1);
    assertThat(beforeBlocked.temporaryObjectId()).isNotEqualTo("obj-1");
  }
}
