package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills;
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
    var tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var store = mock(CheckpointStore.class);
    var options = mock(SandboxStore.class);
    var assets = mock(AssetMaintenanceApi.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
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
  void restoredWorkspaceNeverResurrectsDeletedReuseFilesEvenWhenCheckpointIsEmpty(boolean empty)
      throws Exception {
    var tasks = mock(TaskStore.class);
    var options = mock(SandboxStore.class);
    var code = mock(CodeArtifacts.class);
    var assets = mock(AssetApi.class);
    var metadata = mock(CheckpointStore.class);
    var maintenance = mock(AssetMaintenanceApi.class);
    var archives = mock(WorkspaceArchives.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .kind(TaskKind.AGENT)
            .build();
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(tasks.snapshot("owner", "conversation"))
        .thenReturn(
            new ConversationSnapshot(
                null, List.of(TaskView.builder().id("task").materials(List.of()).build()), 0));
    var reference = new CodeArtifactRef(UUID.randomUUID().toString(), 1);
    when(options.options("owner", "task")).thenReturn(new ExecutionInputs(List.of(), reference));
    when(options.template("owner", "task")).thenReturn("fixed");
    List<CodeArtifactFile> files = new ArrayList<>();
    for (String path : List.of("main.py", "helper.py", "requirements.txt")) {
      byte[] value = ("old:" + path).getBytes(java.nio.charset.StandardCharsets.UTF_8);
      var asset =
          AssetApi.AssetView.builder()
              .id(path)
              .fileName(path)
              .size(value.length)
              .sha256(CodeArtifacts.hash(value))
              .build();
      files.add(
          new CodeArtifactFile(
              path.endsWith("py") ? CodeFileRole.SOURCE : CodeFileRole.ENVIRONMENT,
              path,
              path,
              null,
              asset));
      when(assets.read("owner", path)).thenReturn(new AssetApi.AssetDownload(asset, value));
    }
    var manifest =
        CodeArtifactManifest.builder()
            .title("original")
            .runtime("python")
            .templateId("fixed")
            .entrypoint("main.py")
            .files(files)
            .build();
    when(code.get("owner", reference))
        .thenReturn(
            CodeArtifactVersion.builder()
                .state("published")
                .manifest(manifest)
                .files(files)
                .build());
    byte[] tar = {1, 2, 3};
    var saved =
        CheckpointView.builder()
            .id("checkpoint")
            .ownerId("owner")
            .taskId("task")
            .state("saved")
            .temporaryObjectId("temporary")
            .size(tar.length)
            .sha256(CodeArtifacts.hash(tar))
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
                    .sha256(CodeArtifacts.hash(tar))
                    .build(),
                tar));
    when(archives.unpack(tar))
        .thenReturn(empty ? List.of() : List.of(new WorkspaceFile("main.py", new byte[] {7})));
    var checkpoints =
        new WorkspaceCheckpoints(
            tasks,
            options,
            metadata,
            SandboxFixtures.provider(AssetMaintenanceApi.class, maintenance),
            archives,
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    var workspace =
        new WorkspaceFiles(
            options,
            code,
            SandboxFixtures.provider(AssetApi.class, assets),
            SandboxFixtures.provider(AssetUploadApi.class, mock(AssetUploadApi.class)),
            tasks,
            mock(MaterialContentReader.class));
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
            mock(CodeArtifactTools.class),
            code,
            runs,
            mock(SandboxSkills.class),
            mock(SandboxRunArchives.class));
    try (var opened = execution.open(lease)) {
      assertThat(actual).doesNotContainKeys("helper.py", "requirements.txt");
      assertThat(actual).hasSize(empty ? 0 : 1);
      if (!empty) {
        assertThat(actual.get("main.py")).containsExactly(7);
      }
      verifyNoInteractions(assets);
      verify(tasks, never()).snapshot(any(), any());
    }
  }
}
