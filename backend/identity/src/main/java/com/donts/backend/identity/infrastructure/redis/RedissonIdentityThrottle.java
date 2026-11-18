package com.donts.backend.identity.infrastructure.redis;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.application.device.port.DeviceThrottleOperation;
import com.donts.backend.identity.application.device.port.IdentityRequestThrottle;
import com.donts.backend.identity.application.port.LoginThrottle;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import lombok.RequiredArgsConstructor;
import org.redisson.api.RRateLimiter;
import org.redisson.api.RateType;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class RedissonIdentityThrottle implements LoginThrottle, IdentityRequestThrottle {
  /**
   * 登录接口按来源地址限流的 Redis 键前缀。
   */
  private static final String LOGIN_ADDRESS_PREFIX = "donts:login:rate:address:";

  /**
   * 登录接口按账号名限流的 Redis 键前缀。
   */
  private static final String LOGIN_ACCOUNT_PREFIX = "donts:login:rate:account:";

  /**
   * 设备授权链路按操作维度限流的 Redis 键前缀。
   */
  private static final String IDENTITY_RATE_PREFIX = "donts:identity:rate:";

  /**
   * 所有身份限流使用同一分钟窗口，空闲五分钟后清理关联键。
   */
  private static final Duration INTERVAL = Duration.ofMinutes(1);

  /**
   * 空闲清理时间不小于窗口，避免活跃配额提前消失。
   */
  private static final Duration KEEP_ALIVE = Duration.ofMinutes(5);

  /**
   * 与登录、Sa-Token共用的唯一Redisson客户端。
   */
  private final RedissonClient redis;

  @Override
  public void check(String username, String remoteAddress) {
    // 先限制地址；已拒绝的来源不能继续消耗其他账号的额度。
    acquire(LOGIN_ADDRESS_PREFIX, remoteAddress, 60);
    acquire(LOGIN_ACCOUNT_PREFIX, username, 10);
  }

  @Override
  public void checkPerMinute(DeviceThrottleOperation operation, String subject, int limit) {
    acquire(IDENTITY_RATE_PREFIX + operation.getCode() + ":", subject, limit);
  }

  private void acquire(String keyPrefix, String subject, int limit) {
    String hash;
    try {
      HexFormat hex = HexFormat.of();
      MessageDigest hasher = MessageDigest.getInstance("SHA-256");
      byte[] bytes = subject.getBytes(StandardCharsets.UTF_8);
      byte[] digest = hasher.digest(bytes);
      hash = hex.formatHex(digest);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("JDK SHA-256 unavailable", unavailable);
    }
    RRateLimiter limiter = redis.getRateLimiter(keyPrefix + hash);
    limiter.trySetRate(RateType.OVERALL, limit, INTERVAL, KEEP_ALIVE);
    if (!limiter.tryAcquire()) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }
  }
}
