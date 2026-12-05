package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.asset.api.*;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class WorkspaceRestoreOrderTest {
  @org.junit.jupiter.api.Test
  void missingSnapshotIsAnExplicitRestoreBlocker() {
    var tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var store = mock(CheckpointStore.class);
    var options = mock(SandboxStore.class);
    var assets = mock(AssetMaintenanceApi.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var saved =
        CheckpointView.builder()
            .id("checkpoint")
            .ownerId("owner")
            .taskId("task")
            .state("saved")
            .temporaryObjectId("temporary")
            .templateId("fixed")
            .expiresAt(Instant.now().plusSeconds(600))
            .build();
    when(store.latest("owner", "task", 1)).thenReturn(Optional.of(saved));
    when(options.template("owner", "task")).thenReturn("fixed");
    when(assets.readTemporary("owner", "temporary"))
        .thenThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.NOT_FOUND));
    var checkpoints =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            options,
            store,
            SandboxFixtures.provider(AssetMaintenanceApi.class, assets),
            mock(WorkspaceArchives.class),
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    assertThatThrownBy(() -> checkpoints.restore(lease))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            failure -> assertThat(failure.getCode()).isEqualTo("workspace_checkpoint_unavailable"));
  }

  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void restoredWorkspaceOnlyUploadsSavedCheckpointFiles(boolean empty) throws Exception {
    var tasks = mock(TaskFence.class);
    var materials = mock(TaskMaterialStore.class);
    var options = mock(SandboxStore.class);
    var assets = mock(AssetApi.class);
    var metadata = mock(CheckpointStore.class);
    var maintenance = mock(AssetMaintenanceApi.class);
    var archives = mock(WorkspaceArchives.class);
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(options.options("owner", "task")).thenReturn(ExecutionInputs.empty());
    when(options.template("owner", "task")).thenReturn("fixed");
    byte[] tar = {1, 2, 3};
    var saved =
        CheckpointView.builder()
            .id("checkpoint")
            .ownerId("owner")
            .taskId("task")
            .state("saved")
            .temporaryObjectId("temporary")
            .size(tar.length)
            .sha256(ContentDigests.sha256(tar))
            .templateId("fixed")
            .expiresAt(Instant.now().plusSeconds(600))
            .build();
    when(metadata.latest("owner", "task", 1)).thenReturn(Optional.of(saved));
    when(maintenance.readTemporary("owner", "temporary"))
        .thenReturn(
            new AssetApi.AssetDownload(
                AssetApi.AssetView.builder()
                    .id("temporary")
                    .size(tar.length)
                    .sha256(ContentDigests.sha256(tar))
                    .build(),
                tar));
    when(archives.unpack(tar))
        .thenReturn(empty ? List.of() : List.of(new WorkspaceFile("main.py", new byte[] {7})));
    var checkpoints =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            options,
            metadata,
            SandboxFixtures.provider(AssetMaintenanceApi.class, maintenance),
            archives,
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    var workspace =
        new WorkspaceFiles(
            options,
            SandboxFixtures.provider(AssetApi.class, assets),
            SandboxFixtures.provider(AssetUploadApi.class, mock(AssetUploadApi.class)),
            tasks,
            materials,
            mock(MaterialContentReader.class),
            null);
    var remote = mock(FencedSandbox.class);
    Map<String, byte[]> actual = new HashMap<>();
    doAnswer(
            c -> {
              actual.put(c.getArgument(0), c.getArgument(1));
              return null;
            })
        .when(remote)
        .uploadFile(any(), any());
    var runs = mock(SandboxRuns.class);
    var session =
        new E2bRunSession(
            remote,
            SandboxRun.builder()
                .credentialVersion("version")
                .id("sandbox")
                .ownerId("owner")
                .build(),
            runs,
            SandboxFixtures.connection());
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(lease)).thenReturn(session);
    var execution =
        new SandboxExecution(
            bridge,
            workspace,
            checkpoints,
            runs,
            mock(SandboxSkillProjector.class),
            mock(SandboxRunArchives.class),
            null,
            null,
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
            .executionInputs(workspace.inputs(lease))
            .build();
    try (var demand = execution.demand(lease, snapshot)) {
      demand.session();
      assertThat(actual).hasSize(empty ? 0 : 1);
      if (!empty) {
        assertThat(actual.get("main.py")).containsExactly(7);
      }
      verifyNoInteractions(assets);
      verify(materials, never()).readMaterial(any(), any(), any());
    }
  }

  @ParameterizedTest
  @ValueSource(booleans = {true, false})
  void internetSandboxPrefersPresignedArchiveRestoreAndFallsBackWhenPresignerUnavailable(
      boolean presignerAvailable) throws Exception {
    var tasks = mock(TaskFence.class);
    var options = mock(SandboxStore.class);
    var assets = mock(AssetApi.class);
    var metadata = mock(CheckpointStore.class);
    var maintenance = mock(AssetMaintenanceApi.class);
    var archives = mock(WorkspaceArchives.class);
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(options.options("owner", "task")).thenReturn(ExecutionInputs.empty());
    when(options.template("owner", "task")).thenReturn("fixed");
    byte[] tar = {1, 2, 3, 4};
    String sha256 = ContentDigests.sha256(tar);
    var saved =
        CheckpointView.builder()
            .id("checkpoint")
            .ownerId("owner")
            .taskId("task")
            .state("saved")
            .temporaryObjectId("temporary")
            .size(tar.length)
            .sha256(sha256)
            .templateId("fixed")
            .expiresAt(Instant.now().plusSeconds(600))
            .build();
    when(metadata.latest("owner", "task", 1)).thenReturn(Optional.of(saved));
    java.net.URI presignedUrl =
        java.net.URI.create("https://r2.example.test/tmp/workspace.tar?sig=1");
    when(maintenance.presignTemporaryRead("owner", "temporary", Duration.ofSeconds(60)))
        .thenReturn(
            presignerAvailable
                ? Optional.of(
                    new AssetApi.PresignedDownload(
                        presignedUrl, tar.length, sha256, Instant.now().plusSeconds(60)))
                : Optional.empty());
    when(maintenance.readTemporary("owner", "temporary"))
        .thenReturn(
            new AssetApi.AssetDownload(
                AssetApi.AssetView.builder()
                    .id("temporary")
                    .size(tar.length)
                    .sha256(sha256)
                    .build(),
                tar));
    when(archives.unpack(tar))
        .thenReturn(List.of(new WorkspaceFile("restored.txt", new byte[] {9})));

    var checkpoints =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            options,
            metadata,
            SandboxFixtures.provider(AssetMaintenanceApi.class, maintenance),
            archives,
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    var workspace =
        new WorkspaceFiles(
            options,
            SandboxFixtures.provider(AssetApi.class, assets),
            SandboxFixtures.provider(AssetUploadApi.class, mock(AssetUploadApi.class)),
            tasks,
            mock(TaskMaterialStore.class),
            mock(MaterialContentReader.class),
            null);
    var remote = mock(FencedSandbox.class);
    when(remote.allowInternet()).thenReturn(true);
    var runs = mock(SandboxRuns.class);
    var session =
        new E2bRunSession(
            remote,
            SandboxRun.builder()
                .credentialVersion("version")
                .id("sandbox")
                .ownerId("owner")
                .allowInternet(true)
                .build(),
            runs,
            SandboxFixtures.connection());
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(lease)).thenReturn(session);
    var execution =
        new SandboxExecution(
            bridge,
            workspace,
            checkpoints,
            runs,
            mock(SandboxSkillProjector.class),
            mock(SandboxRunArchives.class),
            null,
            null,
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
            .executionInputs(workspace.inputs(lease))
            .build();
    try (var demand = execution.demand(lease, snapshot)) {
      demand.session();
      if (presignerAvailable) {
        verify(remote).restoreArchive(new ArchiveRestoreTarget(presignedUrl, tar.length, sha256));
        verify(maintenance, never()).readTemporary(any(), any());
        verify(remote, never()).uploadFile(any(), any());
      } else {
        verify(remote, never()).restoreArchive(any());
        verify(maintenance).readTemporary("owner", "temporary");
        verify(remote).uploadFile("restored.txt", new byte[] {9});
      }
    }
  }

  @org.junit.jupiter.api.Test
  void openAbortsBeforeStartingRemoteSandboxWhenUnknownCommandExists() {
    var tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var store = mock(CheckpointStore.class);
    var options = mock(SandboxStore.class);
    var maintenance = mock(AssetMaintenanceApi.class);
    var commandStore =
        mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class);
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    when(store.latest("owner", "task", 1)).thenReturn(Optional.empty());
    when(commandStore.goal("owner", "task", 1, 0))
        .thenReturn(
            List.of(
                SandboxCommand.builder()
                    .callId("call-unknown")
                    .state(SandboxCommandState.UNKNOWN.getCode())
                    .build()));
    var checkpoints =
        new WorkspaceCheckpoints(
            tasks,
            mock(ExecutionHistoryStore.class),
            options,
            store,
            SandboxFixtures.provider(AssetMaintenanceApi.class, maintenance),
            mock(WorkspaceArchives.class),
            Clock.systemUTC(),
            commandStore);
    var bridge = mock(E2bSessionBridge.class);
    var execution =
        new SandboxExecution(
            bridge,
            mock(WorkspaceFiles.class),
            checkpoints,
            mock(SandboxRuns.class),
            mock(SandboxSkillProjector.class),
            mock(SandboxRunArchives.class),
            null,
            null,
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
    assertThatThrownBy(
            () -> {
              try (var demand = execution.demand(lease, snapshot)) {
                demand.session();
              }
            })
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            failure -> assertThat(failure.getCode()).isEqualTo("sandbox_command_unknown"));
    verifyNoInteractions(bridge);
  }
}
