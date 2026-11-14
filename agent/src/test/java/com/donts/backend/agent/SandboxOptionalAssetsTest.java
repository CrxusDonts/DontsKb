package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import java.time.Clock;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class SandboxOptionalAssetsTest {
  @Test
  void ordinaryQuestionsCanStartWithoutS3OrAnySandboxConfiguration() {
    new ApplicationContextRunner()
        .withBean(
            com.donts.backend.identity.api.ExecutionIdentity.class, SandboxFixtures::activeIdentity)
        .withBean(TaskStore.class, () -> mock(TaskStore.class))
        .withBean(SandboxStore.class, () -> mock(SandboxStore.class))
        .withBean(CodeArtifactStore.class, () -> mock(CodeArtifactStore.class))
        .withBean(SandboxAvailability.class, () -> mock(SandboxAvailability.class))
        .withBean(CheckpointStore.class, () -> mock(CheckpointStore.class))
        .withBean(SandboxCommandStore.class, () -> mock(SandboxCommandStore.class))
        .withBean(WorkspaceArchives.class, () -> mock(WorkspaceArchives.class))
        .withBean(Clock.class, Clock::systemUTC)
        .withUserConfiguration(
            SandboxAdmissions.class, CodeArtifacts.class, WorkspaceCheckpoints.class)
        .run(
            context -> {
              assertThat(context.getStartupFailure()).isNull();
              context.getBean(SandboxAdmissions.class).validate("owner", ExecutionInputs.empty());
            });
  }
}
