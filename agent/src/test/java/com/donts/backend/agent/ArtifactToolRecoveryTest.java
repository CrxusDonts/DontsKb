package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.common.error.*;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ArtifactToolRecoveryTest {
  final TaskStore tasks = mock(TaskStore.class);
  final DocumentArtifacts artifacts = mock(DocumentArtifacts.class);
  final ArtifactTools tools =
      new ArtifactTools(
          artifacts,
          mock(BlockSources.class),
          mock(MaterialContentReader.class),
          tasks,
          Schedulers.immediate(),
          mock(com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals.class));
  final ExecutionLease lease =
      ExecutionLease.builder()
          .ownerId("owner")
          .taskId("task")
          .runId("run")
          .goalRevision(1)
          .fencing(1)
          .build();

  ArtifactToolRecoveryTest() {
    when(tasks.fenced(any(), any())).thenAnswer(a -> ((Supplier<?>) a.getArgument(1)).get());
  }

  @Test
  void overflowingVersionReturnsCorrectableDiagnosticInsteadOfCrashingToolLoop() {
    assertThat(
            text(
                call(
                    "prepare_document_artifact",
                    Map.of(
                        "kind",
                        "html",
                        "source",
                        "<html><body>x</body></html>",
                        "expectedVersion",
                        Long.MAX_VALUE))))
        .contains("INVALID_ARGUMENT", "/expectedVersion");
    verifyNoInteractions(artifacts);
  }

  @Test
  void wrongArtifactIdentityIsCorrectableButPermissionFailurePropagates() {
    when(artifacts.inspect(any(), any())).thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    assertThat(text(call("inspect_document_artifact", Map.of("artifactId", "wrong"))))
        .contains("NOT_FOUND", "needs_correction");
    doThrow(new BusinessException(ErrorCode.UNAUTHENTICATED)).when(artifacts).inspect(any(), any());
    assertThatThrownBy(() -> call("inspect_document_artifact", Map.of("artifactId", "wrong")))
        .isInstanceOf(BusinessException.class);
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    var use =
        ToolUseBlock.builder().id(UUID.randomUUID().toString()).name(name).input(input).build();
    return tools
        .toolkit(lease, () -> true)
        .getTool(name)
        .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
        .block();
  }

  String text(ToolResultBlock result) {
    return ((TextBlock) result.getOutput().getFirst()).getText();
  }
}
