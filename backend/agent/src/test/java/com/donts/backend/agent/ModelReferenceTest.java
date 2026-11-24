package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.ModelReferenceStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class ModelReferenceTest {
  @Test
  void referenceSurvivesRunAndRejectsAnotherOwnerTaskGoalOrKind() {
    Map<String, ModelReference> rows = new HashMap<>();
    ModelReferenceStore store =
        new ModelReferenceStore() {
          public ModelReference insert(ModelReference reference) {
            return rows.values().stream()
                .filter(
                    row ->
                        row.kind().equals(reference.kind())
                            && row.ownerId().equals(reference.ownerId())
                            && row.taskId().equals(reference.taskId())
                            && row.goalRevision() == reference.goalRevision()
                            && row.objectId().equals(reference.objectId())
                            && row.version() == reference.version())
                .findFirst()
                .orElseGet(
                    () -> {
                      rows.put(reference.ref(), reference);
                      return reference;
                    });
          }

          public Optional<ModelReference> find(String ref) {
            return Optional.ofNullable(rows.get(ref));
          }
        };
    TaskFence fence =
        new TaskFence() {
          @Override
          public <T> T fenced(RunLease lease, Supplier<T> work) {
            return work.get();
          }

          @Override
          public void assertActive(RunLease lease) {}
        };
    ModelReferences references = new ModelReferences(store, fence);
    RunLease lease =
        RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).runId("run1").build();
    ModelReference issued = references.issue(lease, "candidate", "object", 2, "digest");
    assertThat(references.issue(lease, "candidate", "object", 2, "digest")).isEqualTo(issued);
    assertThatThrownBy(() -> references.issue(lease, "candidate", "object", 2, "different"))
        .isInstanceOf(BusinessException.class);
    assertThat(
            references.resolve(lease.toBuilder().runId("run2").build(), issued.ref(), "candidate"))
        .isEqualTo(issued);
    assertThatThrownBy(
            () ->
                references.resolve(
                    lease.toBuilder().ownerId("other").build(), issued.ref(), "candidate"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                references.resolve(
                    lease.toBuilder().taskId("other").build(), issued.ref(), "candidate"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                references.resolve(
                    lease.toBuilder().goalRevision(2).build(), issued.ref(), "candidate"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> references.resolve(lease, issued.ref(), "artifact"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> references.resolve(lease, issued.ref() + "x", "candidate"))
        .isInstanceOf(BusinessException.class);
  }
}
