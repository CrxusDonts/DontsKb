package com.donts.backend.agent.application.task.port;

/** 后台任务领取、执行进度和会话快照能力。 */
public interface TaskRunContext extends ConversationStore, TaskExecutionStore {}
