package com.donts.backend.agent.application.task.policy.port;

import com.donts.backend.agent.application.task.dto.ExecutionLease;

public interface CorrectionProgressStore {
  int observe(
      ExecutionLease lease,
      String objectKind,
      String objectId,
      String sourceHash,
      String diagnosticsHash,
      String attemptKey);
}
