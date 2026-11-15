package com.donts.backend.agent.application.material.port;

import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.Optional;

/** 执行结果记录；所有方法以租约围栏约束任务与目标修订。 */
public interface ExecutionResultStore {
  Optional<StoredExecutionResult> byCall(ExecutionLease lease, String callId);

  Optional<StoredExecutionResult> find(ExecutionLease lease, String ref);

  /** 仅对相同摘要和长度的旧记录填充分块摘要。 */
  StoredExecutionResult initializeChunkHashes(
      ExecutionLease lease, StoredExecutionResult result, String hashes);

  StoredExecutionResult insert(ExecutionLease lease, StoredExecutionResult result);
}
