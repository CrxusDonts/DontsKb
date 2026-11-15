package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.ExecutionPolicies;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ExecutionPoliciesTest {
  @Test
  void freezesCurrentOwnerLimitsAtEachEpoch() {
    class Store implements ExecutionPolicyStore {
      ExecutionLimits requested = ExecutionLimits.defaults();
      ExecutionPolicySnapshot saved;

      public Optional<ExecutionLimits> requested(String owner) {
        return Optional.of(requested);
      }

      public long revision(String owner) {
        return 0;
      }

      public long lock(String owner) {
        return 0;
      }

      public Optional<com.donts.backend.agent.application.task.dto.ExecutionSettingsReceipt>
          operation(String owner, String operation) {
        return Optional.empty();
      }

      public void save(String owner, long revision, ExecutionLimits limits) {}

      public void record(
          String owner,
          String operation,
          com.donts.backend.agent.application.task.dto.ExecutionSettingsReceipt receipt) {}

      public void insert(ExecutionPolicySnapshot snapshot) {
        saved = snapshot;
      }

      public Optional<ExecutionPolicySnapshot> find(String owner, String task, int epoch) {
        return Optional.ofNullable(saved);
      }
    }
    Store store = new Store();
    var bounds = new com.donts.backend.agent.application.task.ExecutionPolicyBounds();
    ExecutionPolicies policies = new ExecutionPolicies(store, bounds);
    ModelView model = new ModelView("model", "name", "v1", true, "responses");
    ExecutionPolicySnapshot first =
        policies.forNewEpoch(
            "owner",
            "task",
            1,
            model,
            com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults());
    store.requested = new ExecutionLimits(60_000, 2, 3, 16_384, 16, 64);
    ExecutionPolicySnapshot second =
        policies.forNewEpoch(
            "owner",
            "task",
            2,
            model,
            com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults());
    assertThat(first.limits()).isEqualTo(ExecutionLimits.defaults());
    assertThat(second.limits()).isEqualTo(store.requested);
    assertThat(first.modelVersion()).isEqualTo("v1");
    assertThat(first.initialOptions().reasoningEffort()).isNull();
    try {
      var method =
          ExecutionPolicies.class.getMethod(
              "forNewEpoch",
              String.class,
              String.class,
              int.class,
              ModelView.class,
              com.donts.backend.agent.application.model.dto.ModelExecutionOptions.class);
      var initial =
          new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(null, 20000, 240);
      var selected =
          (ExecutionPolicySnapshot) method.invoke(policies, "owner", "task", 4, model, initial);
      assertThat(selected.initialOptions()).isEqualTo(initial);
    } catch (ReflectiveOperationException error) {
      throw new AssertionError(error);
    }

    bounds.setModelRequests(1);
    var restricted =
        policies.forNewEpoch(
            "owner",
            "task",
            3,
            model,
            com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults());
    assertThat(restricted.limits().modelRequests()).isEqualTo(1);
    assertThat(restricted.limitedFields()).containsExactly("modelRequests");
    assertThat(store.requested.modelRequests()).isEqualTo(2);
  }
}
