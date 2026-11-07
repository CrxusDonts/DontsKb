package com.donts.backend.configuration;

import org.redisson.api.RedissonClient;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RedisHealthConfiguration {
  @Bean
  HealthIndicator redisHealthIndicator(RedissonClient redis) {
    return () -> {
      try {
        // 只读探测真实 Redis 连接；不创建健康键，不向公网泄漏异常或连接信息。
        redis.getBucket("donts:health:probe").isExists();
        return Health.up().build();
      } catch (Exception error) {
        return Health.down().build();
      }
    };
  }
}
