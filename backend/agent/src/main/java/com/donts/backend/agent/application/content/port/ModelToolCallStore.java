package com.donts.backend.agent.application.content.port;

import com.donts.backend.agent.application.content.dto.ModelToolCall;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.Optional;

/** 原始工具输入的持久化幂等账本。 */
public interface ModelToolCallStore {
  void insert(RunLease lease, String call, ModelToolCall value);

  Optional<ModelToolCall> find(RunLease lease, String call);
}
