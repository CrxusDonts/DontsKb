package com.donts.backend.agent.application.model.dto;

import java.time.Duration;
import java.util.Set;

/**
 * 一次模型请求的输出、上下文窗口与期限选项；空推理强度表示不发送该选项，空上下文窗口表示按模型族自动推断。
 *
 * @param reasoningEffort 推理强度，可为空
 * @param maxOutputTokens 单次响应最大输出 token 数，必须大于 0
 * @param requestTimeoutSeconds 单次请求超时秒数，范围 30..600
 * @param outputCapSource 额度来源（explicit 或 model_default）
 * @param contextWindowTokens 可选显式上下文窗口上限，范围 8192..4000000 且须大于 maxOutputTokens，可为空
 */
public record ModelExecutionOptions(
    String reasoningEffort,
    int maxOutputTokens,
    int requestTimeoutSeconds,
    String outputCapSource,
    Integer contextWindowTokens) {
  /** SDK 调用允许的最短剩余活跃时间。 */
  public static final long MIN_ACTIVE_MILLIS = 30_000;

  /** 允许显式配置的最小上下文窗口上限（tokens）。 */
  public static final int MIN_CONTEXT_WINDOW_TOKENS = 8_192;

  /** 允许显式配置的最大上下文窗口上限（tokens）。 */
  public static final int MAX_CONTEXT_WINDOW_TOKENS = 4_000_000;

  public ModelExecutionOptions {
    if (outputCapSource == null || !Set.of("explicit", "model_default").contains(outputCapSource)) {
      throw new IllegalArgumentException("Invalid output cap source");
    }
    if (maxOutputTokens < 1 || requestTimeoutSeconds < 30 || requestTimeoutSeconds > 600) {
      throw new IllegalArgumentException("Invalid model execution options");
    }
    if (contextWindowTokens != null
        && (contextWindowTokens < MIN_CONTEXT_WINDOW_TOKENS
            || contextWindowTokens > MAX_CONTEXT_WINDOW_TOKENS
            || contextWindowTokens <= maxOutputTokens)) {
      throw new IllegalArgumentException("Invalid context window tokens");
    }
  }

  public ModelExecutionOptions(
      String reasoningEffort,
      int maxOutputTokens,
      int requestTimeoutSeconds,
      String outputCapSource) {
    this(reasoningEffort, maxOutputTokens, requestTimeoutSeconds, outputCapSource, null);
  }

  public ModelExecutionOptions(
      String reasoningEffort, int maxOutputTokens, int requestTimeoutSeconds) {
    this(reasoningEffort, maxOutputTokens, requestTimeoutSeconds, "explicit", null);
  }

  public Duration requestDeadline(long remainingMillis) {
    if (remainingMillis < MIN_ACTIVE_MILLIS) {
      throw new IllegalStateException("Insufficient active execution time");
    }
    return Duration.ofMillis(Math.min(remainingMillis, requestTimeoutSeconds * 1000L));
  }

  /** 流式空闲超时下限（毫秒）。 */
  private static final long MIN_IDLE_MILLIS = 90_000L;

  /** 流式空闲超时上限（毫秒），允许深度推理模型按用户配置放宽至最高 240 秒。 */
  private static final long MAX_IDLE_MILLIS = 240_000L;

  public Duration idleDeadline(long remainingMillis) {
    long requestMillis = requestDeadline(remainingMillis).toMillis();
    long configuredIdleMillis =
        Math.min(MAX_IDLE_MILLIS, Math.max(MIN_IDLE_MILLIS, requestTimeoutSeconds * 1000L));
    return Duration.ofMillis(Math.min(requestMillis, configuredIdleMillis));
  }

  public static ModelExecutionOptions defaults() {
    return new ModelExecutionOptions(null, 16_384, 180, "model_default");
  }
}
