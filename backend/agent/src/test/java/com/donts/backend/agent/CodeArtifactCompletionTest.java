package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.AssetUploadApi;
import java.time.Clock;
import java.util.*;
import org.junit.jupiter.api.Test;

class CodeArtifactCompletionTest {
  @Test
  void onePublishedArtifactCannotHideAConflictInAnotherArtifact() {
    var store = mock(CodeArtifactStore.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var service =
        new CodeArtifacts(
            mock(TaskStore.class),
            mock(SandboxStore.class),
            store,
            SandboxFixtures.provider(AssetUploadApi.class, mock(AssetUploadApi.class)),
            Clock.systemUTC(),
            SandboxFixtures.activeIdentity());
    var saved =
        CodeArtifactVersion.builder()
            .artifactId("a")
            .files(List.of())
            .version(1)
            .goalRevision(1)
            .state("published")
            .build();
    var conflict = saved.toBuilder().artifactId("b").state("conflict").build();
    when(store.task("owner", "task")).thenReturn(List.of(saved, conflict));
    assertThatThrownBy(() -> service.requireSettled(lease))
        .isInstanceOfSatisfying(
            SandboxFailure.class, e -> assertThat(e.getCode()).isEqualTo("code_version_conflict"));
    when(store.task("owner", "task"))
        .thenReturn(
            List.of(conflict, conflict.toBuilder().version(2).state("published").build(), saved));
    assertThatCode(() -> service.requireSettled(lease)).doesNotThrowAnyException();
  }
}
