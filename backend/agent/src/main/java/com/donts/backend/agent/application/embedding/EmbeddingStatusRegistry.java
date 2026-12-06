package com.donts.backend.agent.application.embedding;

import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/** 进程内维护各账号 Embedding 活跃维度提示、安全错误码与失败指数退避（30s → 2m → 10m）。 */
@Component
public class EmbeddingStatusRegistry {
  /** 连续失败对应的指数退避梯度。 */
  private static final Duration[] BACKOFF_STEPS = {
    Duration.ofSeconds(30), Duration.ofMinutes(2), Duration.ofMinutes(10)
  };

  /** 时钟来源，便于测试精确控制时间推进。 */
  private final Clock clock;

  /** 按账号隔离的运行态快照。 */
  private final ConcurrentHashMap<String, OwnerState> states = new ConcurrentHashMap<>();

  /** 使用系统 UTC 时钟构造默认注册表。 */
  public EmbeddingStatusRegistry() {
    this(Clock.systemUTC());
  }

  /** 使用指定时钟构造注册表，供单元测试验证退避窗口。 */
  public EmbeddingStatusRegistry(Clock clock) {
    this.clock = clock;
  }

  /** 记录某账号在指定配置下实测得到的活跃向量维度，并清零失败退避。 */
  public void recordSuccess(String ownerId, ResolvedEmbeddingConfig config, int actualDimensions) {
    states.put(
        ownerId,
        new OwnerState(
            config.configKey(),
            actualDimensions,
            config.fingerprintForDimension(actualDimensions),
            null,
            0,
            null));
  }

  /** 记录后台调用失败并计算下一次允许重试的时间点。 */
  public void recordFailure(String ownerId, String configKey, String errorCode) {
    Instant now = clock.instant();
    states.compute(
        ownerId,
        (key, prev) -> {
          int failures = prev == null ? 1 : prev.consecutiveFailures() + 1;
          int index = Math.min(failures - 1, BACKOFF_STEPS.length - 1);
          Instant until = now.plus(BACKOFF_STEPS[index]);
          Integer dims =
              prev != null && configKey.equals(prev.configKey()) ? prev.dimensions() : null;
          String fp =
              prev != null && configKey.equals(prev.configKey()) ? prev.fingerprint() : null;
          return new OwnerState(configKey, dims, fp, errorCode, failures, until);
        });
  }

  /** 配置保存或手动测试通过时立即清除退避与历史错误。 */
  public void resetBackoff(String ownerId) {
    states.computeIfPresent(
        ownerId,
        (key, prev) ->
            new OwnerState(prev.configKey(), prev.dimensions(), prev.fingerprint(), null, 0, null));
  }

  /** 判断该账号当前是否处于退避冷却期内。 */
  public boolean isInBackoff(String ownerId) {
    OwnerState state = states.get(ownerId);
    if (state == null || state.backoffUntil() == null) {
      return false;
    }
    return clock.instant().isBefore(state.backoffUntil());
  }

  /** 获取该账号在当前配置下已确认的活跃向量维度。 */
  public Optional<Integer> activeDimension(String ownerId, ResolvedEmbeddingConfig config) {
    if (config.requestedDimensions() != null) {
      return Optional.of(config.requestedDimensions());
    }
    OwnerState state = states.get(ownerId);
    if (state == null || !config.configKey().equals(state.configKey())) {
      return Optional.empty();
    }
    return Optional.ofNullable(state.dimensions());
  }

  /** 获取该账号在当前配置下已确认的活跃向量指纹。 */
  public Optional<String> activeFingerprint(String ownerId, ResolvedEmbeddingConfig config) {
    return activeDimension(ownerId, config).map(config::fingerprintForDimension);
  }

  /** 返回该账号最近一次后台调用的安全错误码。 */
  public String lastErrorCode(String ownerId) {
    OwnerState state = states.get(ownerId);
    return state == null ? null : state.lastErrorCode();
  }

  /**
   * 单账号 Embedding 进程内运行态。
   *
   * @param configKey 对应配置的隔离键
   * @param dimensions 实测向量维度
   * @param fingerprint 对应向量空间指纹
   * @param lastErrorCode 最近一次安全错误码
   * @param consecutiveFailures 连续失败次数
   * @param backoffUntil 退避截止时刻
   */
  private record OwnerState(
      String configKey,
      Integer dimensions,
      String fingerprint,
      String lastErrorCode,
      int consecutiveFailures,
      Instant backoffUntil) {}
}
