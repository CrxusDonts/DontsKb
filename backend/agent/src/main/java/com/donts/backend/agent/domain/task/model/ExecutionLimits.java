package com.donts.backend.agent.domain.task.model;

import lombok.Builder;

/**
 * 每个预算轮次冻结的总额度。
 * @param activeMillis activeMillis 的值
 * @param candidateRepairs candidateRepairs 的值
 * @param modelRequests modelRequests 的值
 * @param outputTokens outputTokens 的值
 * @param targetRepairs targetRepairs 的值
 * @param toolCalls toolCalls 的值
 */
@Builder
public record ExecutionLimits(
    long activeMillis,
    int modelRequests,
    int toolCalls,
    int outputTokens,
    int candidateRepairs,
    int targetRepairs) {
  public ExecutionLimits {
    if (activeMillis < 60_000
        || modelRequests < 1
        || toolCalls < 1
        || outputTokens < 16_384
        || candidateRepairs < 1
        || targetRepairs < 1) {
      throw new IllegalArgumentException("Invalid execution limits");
    }
  }

  public static ExecutionLimits defaults() {
    return new ExecutionLimits(3_600_000, 128, 512, 1_048_576, 16, 64);
  }

  public static ExecutionLimits deploymentDefaults() {
    return new ExecutionLimits(14_400_000, 512, 2048, 4_194_304, 16, 64);
  }

  public ExecutionLimits boundedBy(ExecutionLimits bounds) {
    return new ExecutionLimits(
        Math.min(activeMillis, bounds.activeMillis),
        Math.min(modelRequests, bounds.modelRequests),
        Math.min(toolCalls, bounds.toolCalls),
        Math.min(outputTokens, bounds.outputTokens),
        Math.min(candidateRepairs, bounds.candidateRepairs),
        Math.min(targetRepairs, bounds.targetRepairs));
  }
}
