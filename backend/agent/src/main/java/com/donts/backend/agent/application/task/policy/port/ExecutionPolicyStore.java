package com.donts.backend.agent.application.task.policy.port;

import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsReceipt;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import java.util.Optional;

public interface ExecutionPolicyStore {
  Optional<ExecutionLimits> requested(String owner);

  long revision(String owner);

  long lock(String owner);

  Optional<ExecutionSettingsReceipt> operation(String owner, String operation);

  void save(String owner, long baseRevision, ExecutionLimits limits);

  void record(String owner, String operation, ExecutionSettingsReceipt receipt);

  void insert(ExecutionPolicySnapshot snapshot);

  Optional<ExecutionPolicySnapshot> find(String owner, String task, int epoch);
}
