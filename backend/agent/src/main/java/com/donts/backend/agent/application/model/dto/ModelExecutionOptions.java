package com.donts.backend.agent.application.model.dto;

import java.time.Duration;
import java.util.Set;

/**
 * 一次模型请求的输出与期限选项；空推理强度表示不发送该选项。
 * @param outputCapSource 额度来源。旧绑定缺少来源时保留原数值。
 * @param maxOutputTokens maxOutputTokens 的值
 * @param reasoningEffort reasoningEffort 的值
 * @param requestTimeoutSeconds requestTimeoutSeconds 的值
 */
public record ModelExecutionOptions(
    String reasoningEffort,
    int maxOutputTokens,
    int requestTimeoutSeconds,
    String outputCapSource) {
  /** SDK 调用允许的最短剩余活跃时间。 */
  public static final long MIN_ACTIVE_MILLIS = 30_000;

  public ModelExecutionOptions {
    if (outputCapSource == null) {
      outputCapSource = "legacy";
    }
    if (!Set.of("explicit", "model_default", "legacy").contains(outputCapSource)) {
      throw new IllegalArgumentException("Invalid output cap source");
    }
    if (maxOutputTokens < 1 || requestTimeoutSeconds < 30 || requestTimeoutSeconds > 600) {
      throw new IllegalArgumentException("Invalid model execution options");
    }
  }

  public ModelExecutionOptions(
      String reasoningEffort, int maxOutputTokens, int requestTimeoutSeconds) {
    this(reasoningEffort, maxOutputTokens, requestTimeoutSeconds, "explicit");
  }

  public Duration requestDeadline(long remainingMillis) {
    if (remainingMillis < MIN_ACTIVE_MILLIS) {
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
    return new ModelExecutionOptions(null, 16_384, 180, "model_default");
  }
}
