package com.donts.backend.agent.infrastructure.execution.memory;

import java.time.Duration;
import java.util.Objects;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 默认每五秒领取；同账号新输入延迟三十秒合流，连续输入最多等待四个静默窗口。
 *
 * @param maintenanceInterval 历史补扫与过期回收间隔
 * @param pollDelay 队列轮询之间的停顿
 * @param quietPeriod 同账号连续原话的静默窗口
 */
@ConfigurationProperties("backend.agent.memory-review")
public record MemoryReviewTiming(
    @DefaultValue("5s") Duration pollDelay,
    @DefaultValue("30s") Duration quietPeriod,
    @DefaultValue("1m") Duration maintenanceInterval) {
  public MemoryReviewTiming {
    Objects.requireNonNull(pollDelay);
    Objects.requireNonNull(quietPeriod);
    Objects.requireNonNull(maintenanceInterval);
    if (pollDelay.toMillis() < 1
        || quietPeriod.isNegative()
        || quietPeriod.compareTo(Duration.ofMinutes(5)) > 0
        || maintenanceInterval.toMillis() < 1) {
      throw new IllegalArgumentException("无效的记忆回顾间隔");
    }
  }
}
