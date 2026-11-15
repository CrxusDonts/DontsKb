package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 当前执行策略使用的不可变数据。
 * @param ownerId ownerId 的值
 * @param toolName toolName 的值
 * @param inputHash inputHash 的值
 */
public record ToolAskRow(String ownerId, String toolName, String inputHash) {}
