package com.donts.backend.agent.application.task.port;

/** 在任务围栏内读取和写入执行记录。 */
public interface FencedExecutionHistory extends TaskFence, ExecutionHistoryStore {}
