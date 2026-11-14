package com.donts.backend.agent.application.task.port;

/** Agent 运行所需的会话、执行记录和冻结材料能力。 */
public interface TaskRuntimeContext
    extends TaskRunContext, FencedTaskMaterials, TaskExecutionContext {}
