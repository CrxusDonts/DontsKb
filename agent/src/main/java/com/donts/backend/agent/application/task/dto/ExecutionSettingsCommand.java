package com.donts.backend.agent.application.task.dto;

/**
 * 当前执行策略使用的不可变数据。
 * @param operationId operationId 的值
 * @param baseRevision baseRevision 的值
 * @param requested requested 的值
 */
public record ExecutionSettingsCommand(
    String operationId, Long baseRevision, ExecutionSettingsValues requested) {}
