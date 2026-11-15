package com.donts.backend.agent.application.task.dto;

import java.time.Duration;

/**
 * 数据库时钟与本轮已用额度计算出的剩余值。
 * @param activeMillis activeMillis 的值
 * @param modelRequests modelRequests 的值
 */
public record ExecutionBudgetRemaining(long activeMillis, int modelRequests) {
  public int maxIterations() {
    return Math.max(0, modelRequests) + 2;
  }

  public Duration phaseDeadline() {
    if (activeMillis <= 0) {
      throw new IllegalStateException("Active execution budget exhausted");
    }
    return Duration.ofMillis(activeMillis);
  }
}
