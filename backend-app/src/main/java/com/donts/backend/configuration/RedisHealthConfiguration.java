package com.donts.backend.configuration;

import org.redisson.api.RedissonClient;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RedisHealthConfiguration {
  /**
   * 仅作只读存在性探测的固定 Redis 键名，不实际写入任何键值。
   */
  private static final String HEALTH_PROBE_KEY = "donts:health:probe";

  @Bean
  HealthIndicator redisHealthIndicator(RedissonClient redis) {
    return () -> {
      try {
        // 只读探测真实 Redis 连接；不创建健康键，不向公网泄漏异常或连接信息。
        redis.getBucket(HEALTH_PROBE_KEY).isExists();
        return Health.up().build();
      } catch (Exception _) {
        return Health.down().build();
      }
    };
  }
}
