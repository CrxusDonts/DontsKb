package com.donts.backend.agent.application.task.dto;

import java.util.List;

/**
 * 当前执行策略使用的不可变数据。
 * @param revision revision 的值
 * @param requested requested 的值
 * @param effective effective 的值
 * @param deploymentBounds deploymentBounds 的值
 * @param limitedFields limitedFields 的值
 */
public record ExecutionSettingsView(
    long revision,
    ExecutionSettingsValues requested,
    ExecutionSettingsValues effective,
    ExecutionSettingsValues deploymentBounds,
    List<String> limitedFields) {}
