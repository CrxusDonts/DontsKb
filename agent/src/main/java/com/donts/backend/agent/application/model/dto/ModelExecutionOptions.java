package com.donts.backend.agent.application.model.dto;

import java.time.Duration;

/**
 * 一次模型请求的输出与期限选项；空推理强度表示不发送该选项。
 * @param maxOutputTokens maxOutputTokens 的值
 * @param reasoningEffort reasoningEffort 的值
 * @param requestTimeoutSeconds requestTimeoutSeconds 的值
 */
public record ModelExecutionOptions(
    String reasoningEffort, int maxOutputTokens, int requestTimeoutSeconds) {
  public ModelExecutionOptions {
    if (maxOutputTokens < 1 || requestTimeoutSeconds < 30 || requestTimeoutSeconds > 600) {
      throw new IllegalArgumentException("Invalid model execution options");
    }
  }

  public Duration requestDeadline(long remainingMillis) {
    if (remainingMillis < 30_000) {
      throw new IllegalStateException("Insufficient active execution time");
    }
    return Duration.ofMillis(Math.min(remainingMillis, requestTimeoutSeconds * 1000L));
  }

  public Duration idleDeadline(long remainingMillis) {
    return requestDeadline(remainingMillis).compareTo(Duration.ofSeconds(90)) < 0
        ? requestDeadline(remainingMillis)
        : Duration.ofSeconds(90);
  }

  public static ModelExecutionOptions defaults() {
    return new ModelExecutionOptions(null, 16_384, 180);
  }
}
