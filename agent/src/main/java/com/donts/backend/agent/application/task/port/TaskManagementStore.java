package com.donts.backend.agent.application.task.port;

/** 任务受理和用户命令所需的会话与材料能力。 */
public interface TaskManagementStore extends TaskCommandStore, TaskMaterialContext {}
