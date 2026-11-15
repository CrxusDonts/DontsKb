package com.donts.backend.agent.application.task.port;

/** 在任务围栏内读取会话及其事件。 */
public interface FencedConversation extends ConversationStore, TaskFence {}
