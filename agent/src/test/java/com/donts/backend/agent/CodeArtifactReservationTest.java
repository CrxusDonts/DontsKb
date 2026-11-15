package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import java.time.Clock;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class CodeArtifactReservationTest {
  @Test
  void reservationIsNotPublicationAndReplayFreezesManifestAndVersion() {
    var tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var sandbox = mock(SandboxStore.class);
    when(sandbox.options(any(), any())).thenReturn(new ExecutionInputs(List.of(), null));
    when(sandbox.template(any(), any())).thenReturn("fixed");
    var store = mock(CodeArtifactStore.class);
    when(store.allocate(any(), any())).thenReturn(1);
    var uploads = mock(AssetUploadApi.class);
    var code =
        new CodeArtifacts(
            tasks,
            sandbox,
            store,
            SandboxFixtures.provider(AssetUploadApi.class, uploads),
            Clock.systemUTC(),
            SandboxFixtures.activeIdentity());
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .conversationId("conversation")
            .goalRevision(1)
            .build();
    var manifest =
        CodeArtifactManifest.builder()
            .title("plot")
            .entrypoint("main.py")
            .runtime("python")
            .files(
                List.of(
                    new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                    new CodeArtifactFile(
                        CodeFileRole.ENVIRONMENT, "runtime.json", "runtime.json", null, null)))
            .build();
    when(sandbox.latest("owner", "task"))
        .thenReturn(
            Optional.of(
                com.donts.backend.agent.application.sandbox.dto.SandboxRun.builder()
                    .credentialVersion("version")
                    .id("sandbox")
                    .ownerId("owner")
                    .taskId("task")
                    .agentRunId("run")
                    .goalRevision(1)
                    .status("running")
                    .deadline(java.time.Instant.now().plusSeconds(600))
                    .executionStatus("not_run")
                    .build()));
    var reserved = code.reserve(lease, manifest, "prepare", null);
    assertThat(reserved.manifestHash())
        .isEqualTo(
            CodeArtifacts.hash(
                com.donts.backend.common.json.JsonUtils.toCanonicalJson(
                        Map.of("manifest", reserved.manifest(), "baseVersion", 0))
                    .getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    assertThat(reserved.state()).isEqualTo("preparing");
    assertThat(reserved.receipt()).isNull();
    assertThat(reserved.manifest().templateId()).isEqualTo("fixed");
    when(store.operation("owner", "task", "prepare")).thenReturn(Optional.of(reserved));
    when(store.operationHash("owner", "task", "prepare")).thenReturn(reserved.manifestHash());
    assertThat(code.reserve(lease, manifest, "prepare", null)).isEqualTo(reserved);
    assertThatThrownBy(
            () ->
                code.reserve(lease, manifest.toBuilder().title("changed").build(), "prepare", null))
        .isInstanceOf(BusinessException.class);
    when(store.version("owner", new CodeArtifactRef(reserved.artifactId(), 1)))
        .thenReturn(Optional.of(reserved));
    assertThatThrownBy(() -> code.get("owner", new CodeArtifactRef(reserved.artifactId(), 1)))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(uploads);
    verify(store, times(1)).allocate(any(), any());
  }

  @Test
  void secretFilenamesAreRefusedInBothSavedAndWorkspacePathsIgnoringCase() {
    for (String path : List.of(".ENV", "source/.AWS/credentials", "Agent-model.env")) {
      assertThatThrownBy(
              () -> new CodeArtifactFile(CodeFileRole.SOURCE, path, "main.py", null, null))
          .isInstanceOf(BusinessException.class);
      assertThatThrownBy(
              () -> new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", path, null, null))
          .isInstanceOf(BusinessException.class);
    }
  }
}
