package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.content.port.*;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.*;
import com.donts.backend.agent.infrastructure.content.source.*;
import com.donts.backend.knowledge.api.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class ArtifactDependencyTest {
  @Test
  void ordinaryAgentCanStartWithAssetsDisabledAndArtifactPreparationReportsMissingDependency() {
    var tasks = mock(TaskFence.class);
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
    var store = mock(DocumentArtifactStore.class);
    when(store.call(any(), any())).thenReturn(Optional.empty());
    new ApplicationContextRunner()
        .withBean(DocumentArtifactStore.class, () -> store)
        .withBean(TaskFence.class, () -> tasks)
        .withBean(
            TaskMaterialStore.class,
            () -> mock(com.donts.backend.agent.application.material.port.TaskMaterialStore.class))
        .withBean(ArtifactSources.class, NativeArtifactSources::new)
        .withBean(ArtifactRenderer.class, () -> mock(ArtifactRenderer.class))
        .withBean(DocumentCandidateStore.class, () -> mock(DocumentCandidateStore.class))
        .withBean(KnowledgeApi.class, () -> mock(KnowledgeApi.class))
        .withBean(DocumentArtifacts.class)
        .withBean(BlockSources.class)
        .run(
            context -> {
              assertThat(context).hasNotFailed();
              var result =
                  context
                      .getBean(DocumentArtifacts.class)
                      .prepare(
                          RunLease.builder()
                              .ownerId("o")
                              .taskId("t")
                              .runId("r")
                              .fencing(1)
                              .goalRevision(1)
                              .build(),
                          "call",
                          ArtifactCommand.builder()
                              .kind(ArtifactKind.HTML)
                              .source("<html><body>valid</body></html>")
                              .build());
              assertThat(result.state()).isEqualTo(ArtifactState.UNAVAILABLE);
              assertThat(result.issues().getFirst().code()).isEqualTo("DEPENDENCY_UNAVAILABLE");
            });
  }
}
