package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.contentedit.BlockSourceTool;
import com.donts.backend.common.error.*;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ArtifactToolRecoveryTest {
  final TaskFence tasks = mock(TaskFence.class);
  final DocumentArtifacts artifacts = mock(DocumentArtifacts.class);
  final BlockSources sources = mock(BlockSources.class);
  final com.donts.backend.agent.application.content.ModelReferences refs = references(tasks);
  final ArtifactTools tools =
      new ArtifactTools(
          new BlockSourceTool(sources, tasks, Schedulers.immediate()),
          artifacts,
          sources,
          mock(MaterialContentReader.class),
          tasks,
          mock(TaskMaterialStore.class),
          Schedulers.immediate(),
          mock(ArtifactVisuals.class),
          refs,
          mock(com.donts.backend.agent.application.task.CorrectionProgress.class),
          ModelToolCallFixtures.memory());
  final RunLease lease =
      RunLease.builder()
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
        .contains("unexpected_field", "/expectedVersion");
    verifyNoInteractions(artifacts);
  }

  @Test
  void wrongArtifactIdentityIsCorrectableButPermissionFailurePropagates() {
    assertThat(
            text(
                call(
                    "inspect_document_artifact",
                    Map.of("artifactRef", UUID.randomUUID().toString()))))
        .contains("invalid_reference", "needs_correction");
    String ref = refs.issue(lease, "artifact", "owned", 1, "digest").ref();
    doThrow(new BusinessException(ErrorCode.UNAUTHENTICATED)).when(artifacts).inspect(any(), any());
    assertThatThrownBy(() -> call("inspect_document_artifact", Map.of("artifactRef", ref)))
        .isInstanceOf(BusinessException.class);
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    var use =
        ToolUseBlock.builder().id(UUID.randomUUID().toString()).name(name).input(input).build();
    return tools
        .toolkit(lease, () -> true, Set.of("html", "mermaid", "drawio"))
        .getTool(name)
        .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
        .block();
  }

  String text(ToolResultBlock result) {
    return ((TextBlock) result.getOutput().getFirst()).getText();
  }

  private static com.donts.backend.agent.application.content.ModelReferences references(
      TaskFence tasks) {
    var rows =
        new java.util.HashMap<
            String, com.donts.backend.agent.application.content.dto.ModelReference>();
    var store =
        new com.donts.backend.agent.application.content.port.ModelReferenceStore() {
          public com.donts.backend.agent.application.content.dto.ModelReference insert(
              com.donts.backend.agent.application.content.dto.ModelReference value) {
            rows.put(value.ref(), value);
            return value;
          }

          public java.util.Optional<com.donts.backend.agent.application.content.dto.ModelReference>
              find(String ref) {
            return java.util.Optional.ofNullable(rows.get(ref));
          }
        };
    return new com.donts.backend.agent.application.content.ModelReferences(store, tasks);
  }
}
