package com.donts.backend.agent.application.task.port;

/** 事务感知适配器的组合入口；消费者优先依赖实际使用的能力。 */
public interface TaskStore
    extends TaskManagementStore, TaskRuntimeContext, FencedConversation, FencedExecutionHistory {}
