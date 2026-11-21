package com.donts.backend.agent.application.capability.port;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;

/** 任务准入阶段的能力快照冻结端口。 */
public interface TaskCapabilityAdmission {
  default void freeze(
      SessionReference session,
      String taskId,
      TaskKind kind,
      ExecutionInputs inputs,
      String template) {
    freeze(session, taskId, kind, inputs, template, List.of());
  }

  void freeze(
      SessionReference session,
      String taskId,
      TaskKind kind,
      ExecutionInputs inputs,
      String template,
      List<String> requestedSkillIds);

  /** 返回任务准入时显式指定的技能标识（按字典序排序），用于幂等操作核对。 */
  default List<String> pinnedSkillIds(String ownerId, String taskId) {
    return List.of();
  }
}
