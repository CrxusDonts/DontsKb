package com.donts.backend.agent.application.capability.port;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;

/** 任务准入阶段的能力快照冻结端口。 */
public interface TaskCapabilityAdmission {
  void freeze(
      SessionReference session,
      String taskId,
      TaskKind kind,
      ExecutionInputs inputs,
      String template);
}
