package com.donts.backend.agent.application.task.port;

/** 任务受理和用户命令所需的会话与材料能力。 */
public interface TaskManagementStore extends TaskCommandStore, TaskMaterialContext {
  /** Read one owner-scoped page tied to an existing snapshot cursor. */
  com.donts.backend.agent.application.task.dto.StreamMessagePage messagePage(
      String owner, String task, String cursor);
}
