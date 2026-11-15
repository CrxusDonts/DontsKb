package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.task.ExecutionPolicies;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.common.error.BusinessException;
import java.util.*;
import org.junit.jupiter.api.Test;

class ExecutionSettingsTest {
  @Test
  void savesWithCasAndReplaysAnIdenticalOperation() {
    class Store implements ExecutionPolicyStore {
      ExecutionLimits value;
      long revision;
      Map<String, ExecutionSettingsReceipt> receipts = new HashMap<>();

      public Optional<ExecutionLimits> requested(String owner) {
        return Optional.ofNullable(value);
      }

      public void insert(ExecutionPolicySnapshot snapshot) {}

      public Optional<ExecutionPolicySnapshot> find(String owner, String task, int epoch) {
        return Optional.empty();
      }

      public long revision(String owner) {
        return revision;
      }

      public long lock(String owner) {
        return revision;
      }

      public Optional<ExecutionSettingsReceipt> operation(String owner, String operation) {
        return Optional.ofNullable(receipts.get(owner + operation));
      }

      public void save(String owner, long baseRevision, ExecutionLimits limits) {
        value = limits;
        revision++;
      }

      public void record(String owner, String operation, ExecutionSettingsReceipt receipt) {
        receipts.put(owner + operation, receipt);
      }
    }
    Store store = new Store();
    var service =
        new ExecutionPolicies(
            store, new com.donts.backend.agent.application.task.ExecutionPolicyBounds());
    var requested = new ExecutionSettingsValues(60_000, 3, 4, 16_384);
    String operation = UUID.randomUUID().toString();
    var command = new ExecutionSettingsCommand(operation, 0L, requested);
    assertThat(service.save("owner", command).revision()).isEqualTo(1);
    assertThat(service.save("owner", command).revision()).isEqualTo(1);
    assertThatThrownBy(
            () ->
                service.save(
                    "owner",
                    new ExecutionSettingsCommand(
                        operation, 0L, ExecutionSettingsValues.defaults())))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                service.save(
                    "owner",
                    new ExecutionSettingsCommand(UUID.randomUUID().toString(), 0L, requested)))
        .isInstanceOf(BusinessException.class);
    var invalid = new ExecutionSettingsValues(60_000, 513, 4, 16_384);
    assertThatThrownBy(
            () ->
                service.save(
                    "owner",
                    new ExecutionSettingsCommand(UUID.randomUUID().toString(), 1L, invalid)))
        .isInstanceOf(
            com.donts.backend.agent.application.task.ExecutionSettingsValidationException.class)
        .hasMessageContaining("modelRequests");
  }
}
