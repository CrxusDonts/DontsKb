package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import java.util.Optional;

public interface TaskExecutionStore {
  void reserveTool(ExecutionLease lease, String tool);

  void plan(ExecutionLease lease, String text);

  void retryAnswer(ExecutionLease lease);

  void rubric(ExecutionLease lease, RubricCheck check);

  Optional<ExecutionLease> claim();

  boolean heartbeat(ExecutionLease lease);

  void reserveModel(ExecutionLease lease);

  void delta(ExecutionLease lease, String text);

  void thinking(ExecutionLease lease, String text);

  /** 原生模型或工具生成阶段的展示进度，不代表已经执行。 */
  void progress(ExecutionLease lease, String action);

  void finish(ExecutionLease lease, String answer, String blocker);

  void recoverExpired();
}
