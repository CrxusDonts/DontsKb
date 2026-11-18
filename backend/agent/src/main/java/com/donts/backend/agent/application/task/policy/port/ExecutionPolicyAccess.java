package com.donts.backend.agent.application.task.policy.port;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import java.util.Optional;

/** 执行策略读取与新预算周期写入端口。 */
public interface ExecutionPolicyAccess {
  Optional<ExecutionPolicySnapshot> find(String owner, String task, int epoch);

  ExecutionPolicySnapshot forNewEpoch(
      String owner, String task, int epoch, ModelView binding, ModelExecutionOptions options);
}
