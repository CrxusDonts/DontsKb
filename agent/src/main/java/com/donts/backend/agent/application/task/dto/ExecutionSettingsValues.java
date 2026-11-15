package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.domain.task.model.ExecutionLimits;

/**
 * 当前执行策略使用的不可变数据。
 * @param activeMillis activeMillis 的值
 * @param modelRequests modelRequests 的值
 * @param toolCalls toolCalls 的值
 * @param outputTokens outputTokens 的值
 */
public record ExecutionSettingsValues(
    long activeMillis, int modelRequests, int toolCalls, int outputTokens) {
  public static ExecutionSettingsValues from(ExecutionLimits limits) {
    return new ExecutionSettingsValues(
        limits.activeMillis(), limits.modelRequests(), limits.toolCalls(), limits.outputTokens());
  }

  public ExecutionLimits limits() {
    return new ExecutionLimits(activeMillis, modelRequests, toolCalls, outputTokens, 16, 64);
  }

  public static ExecutionSettingsValues defaults() {
    return from(ExecutionLimits.defaults());
  }
}
