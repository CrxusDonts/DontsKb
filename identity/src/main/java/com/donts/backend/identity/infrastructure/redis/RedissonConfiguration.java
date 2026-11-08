package com.donts.backend.identity.infrastructure.redis;

import cn.dev33.satoken.dao.SaTokenDaoForRedisson;
import java.time.Duration;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

@Configuration
public class RedissonConfiguration {
  @Bean(destroyMethod = "shutdown")
  public RedissonClient redissonClient(Environment environment) {
    Config configuration = connectionConfiguration(environment);
    return Redisson.create(configuration);
  }

  @Bean
  public SaTokenDaoForRedisson saTokenDao(RedissonClient redis) {
    // 官方DAO使用StringCodec与Sa-Token JSON插件，不引入自定义会话存储或原生对象反序列化。
    return new SaTokenDaoForRedisson(redis);
  }

  Config connectionConfiguration(Environment environment) {
    // 1. 沿用既有配置键和环境变量，密码独立设置，不能拼入Redis地址或日志。
    String host = environment.getProperty("spring.data.redis.host", "127.0.0.1");
    int port = environment.getProperty("spring.data.redis.port", Integer.class, 6379);
    int database = environment.getProperty("spring.data.redis.database", Integer.class, 0);
    if (host.isBlank() || port < 1 || port > 65535 || database < 0) {
      throw new IllegalArgumentException("Redis主机、端口或数据库编号不合法");
    }
    String addressHost = host.contains(":") && !host.startsWith("[") ? "[" + host + "]" : host;
    String password = environment.getProperty("spring.data.redis.password");
    String username = environment.getProperty("spring.data.redis.username");
    Binder binder = Binder.get(environment);
    Duration connectTimeout =
        binder
            .bind("spring.data.redis.connect-timeout", Duration.class)
            .orElse(Duration.ofSeconds(3));
    Duration commandTimeout =
        binder.bind("spring.data.redis.timeout", Duration.class).orElse(Duration.ofSeconds(3));
    if (connectTimeout.toMillis() < 1 || commandTimeout.toMillis() < 1) {
      throw new IllegalArgumentException("Redis连接和命令超时必须至少为1毫秒");
    }

    // 2. 小型个人后端使用有界连接池和线程，不自动重试可能已经消费限流配额的写命令。
    Config config = new Config();
    config.setCodec(StringCodec.INSTANCE).setThreads(2).setNettyThreads(2);
    config.setPassword(password == null || password.isEmpty() ? null : password);
    config.setUsername(username == null || username.isEmpty() ? null : username);
    config
        .useSingleServer()
        .setAddress("redis://" + addressHost + ":" + port)
        .setDatabase(database)
        .setConnectTimeout(Math.toIntExact(connectTimeout.toMillis()))
        .setTimeout(Math.toIntExact(commandTimeout.toMillis()))
        .setRetryAttempts(0)
        .setConnectionMinimumIdleSize(1)
        .setConnectionPoolSize(8)
        .setSubscriptionConnectionMinimumIdleSize(1)
        .setSubscriptionConnectionPoolSize(2);
    return config;
  }
}
