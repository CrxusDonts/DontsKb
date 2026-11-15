package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.AgentExecutionOutcome;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import java.util.Optional;

public interface TaskExecutionStore {

  void reserveTool(
      ExecutionLease lease,
      String tool,
      String call,
      String inputHash,
      boolean ask,
      boolean trustedRecovery);

  void plan(ExecutionLease lease, String text);

  void retryAnswer(ExecutionLease lease);

  void rubric(ExecutionLease lease, RubricCheck check);

  Optional<ExecutionLease> claim();

  boolean heartbeat(ExecutionLease lease);

  void reserveModel(ExecutionLease lease, String operation, int maxOutput);

  void settleModel(ExecutionLease lease, String operation, int input, int output, int cached);

  ExecutionBudgetRemaining remaining(ExecutionLease lease);

  void appendDeltas(ExecutionLease lease, StreamDeltaBatch batch);

  void delta(ExecutionLease lease, String text);

  void thinking(ExecutionLease lease, String text);

  /** 原生模型或工具生成阶段的展示进度，不代表已经执行。 */
  void progress(ExecutionLease lease, String action);

  void finish(ExecutionLease lease, String answer, String blocker);

  void finish(ExecutionLease lease, AgentExecutionOutcome outcome);

  void recoverExpired();
}
