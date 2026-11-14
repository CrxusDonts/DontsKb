package com.donts.backend.agent.application.task.port;

/** 执行中间件使用的预算、进度与执行记录能力。 */
public interface TaskExecutionContext extends TaskExecutionStore, ExecutionHistoryStore {}
