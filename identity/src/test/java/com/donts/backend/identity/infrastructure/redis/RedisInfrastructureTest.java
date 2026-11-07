package com.donts.backend.identity.infrastructure.redis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import cn.dev33.satoken.dao.SaTokenDaoForRedisson;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Duration;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.redisson.api.RRateLimiter;
import org.redisson.api.RateType;
import org.redisson.api.RedissonClient;
import org.redisson.client.RedisConnectionException;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.redisson.config.SingleServerConfig;
import org.springframework.mock.env.MockEnvironment;

class RedisInfrastructureTest {
  /**
   * 唯一Redis客户端的外部边界，不建立网络连接。
   */
  private final RedissonClient redis = mock(RedissonClient.class);

  /**
   * 同一来源地址在所有应用实例共享的成熟限流器。
   */
  private final RRateLimiter address = mock(RRateLimiter.class);

  /**
   * 同一账号在所有应用实例共享的成熟限流器。
   */
  private final RRateLimiter account = mock(RRateLimiter.class);

  @Test
  void admitsLoginThroughBothDistributedLimitsAndExpiresIdleLimiterKeys() {
    allowLimiters();
    new RedissonIdentityThrottle(redis).check("alice", "127.0.0.1");
    verify(address).trySetRate(RateType.OVERALL, 60, Duration.ofMinutes(1), Duration.ofMinutes(5));
    verify(account).trySetRate(RateType.OVERALL, 10, Duration.ofMinutes(1), Duration.ofMinutes(5));
    verify(address).tryAcquire();
    verify(account).tryAcquire();
    ArgumentCaptor<String> keys = ArgumentCaptor.forClass(String.class);
    verify(redis, times(2)).getRateLimiter(keys.capture());
    assertThat(keys.getAllValues())
        .allSatisfy(
            key -> {
              assertThat(key).matches("donts:login:rate:(address|account):[0-9a-f]{64}");
              assertThat(key).doesNotContain("alice", "127.0.0.1");
            });
  }

  @Test
  void rejectsExhaustedAddressWithoutChargingAnotherAccountLimit() {
    allowLimiters();
    when(address.tryAcquire()).thenReturn(false);
    assertRateLimited(() -> new RedissonIdentityThrottle(redis).check("alice", "127.0.0.1"));
    verify(redis, never()).getRateLimiter(startsWith("donts:login:rate:account:"));
  }

  @Test
  void rejectsExhaustedAccountWithoutCreatingSessionOrWaiting() {
    allowLimiters();
    when(account.tryAcquire()).thenReturn(false);
    assertRateLimited(() -> new RedissonIdentityThrottle(redis).check("alice", "127.0.0.1"));
  }

  @Test
  void dependencyFailurePropagatesToCentralHttpErrorMapping() {
    when(redis.getRateLimiter(anyString()))
        .thenThrow(new RedisConnectionException("test-only unavailable"));
    RedissonIdentityThrottle throttle = new RedissonIdentityThrottle(redis);
    assertThatThrownBy(() -> throttle.check("alice", "127.0.0.1"))
        .isInstanceOf(RedisConnectionException.class);
  }

  @Test
  void deviceRequestsUseTheSharedMinuteWindowWithoutChangingTheirKeyNamespace() {
    RRateLimiter device = mock(RRateLimiter.class);
    when(redis.getRateLimiter(startsWith("donts:identity:rate:device-authorize:")))
        .thenReturn(device);
    when(device.tryAcquire()).thenReturn(true);
    RedissonIdentityThrottle throttle = new RedissonIdentityThrottle(redis);

    throttle.checkPerMinute("device-authorize", "127.0.0.1", 10);
    verify(device).trySetRate(RateType.OVERALL, 10, Duration.ofMinutes(1), Duration.ofMinutes(5));
    ArgumentCaptor<String> key = ArgumentCaptor.forClass(String.class);
    verify(redis).getRateLimiter(key.capture());
    assertThat(key.getValue())
        .matches("donts:identity:rate:device-authorize:[0-9a-f]{64}")
        .doesNotContain("127.0.0.1");

    when(device.tryAcquire()).thenReturn(false);
    assertRateLimited(() -> throttle.checkPerMinute("device-authorize", "127.0.0.1", 10));
  }

  @Test
  void bindsExistingEnvironmentWithFiniteTimeoutsSmallPoolsAndStringCodec() {
    MockEnvironment environment =
        new MockEnvironment()
            .withProperty("spring.data.redis.host", "localhost")
            .withProperty("spring.data.redis.port", "16379")
            .withProperty("spring.data.redis.password", "test-only-password")
            .withProperty("spring.data.redis.connect-timeout", "2s")
            .withProperty("spring.data.redis.timeout", "1500ms");
    Config config = new RedissonConfiguration().connectionConfiguration(environment);
    SingleServerConfig single = config.useSingleServer();
    assertThat(single.getAddress()).isEqualTo("redis://localhost:16379");
    assertThat(config.getPassword()).isEqualTo("test-only-password");
    assertThat(config.getCodec()).isSameAs(StringCodec.INSTANCE);
    assertThat(single.getConnectTimeout()).isEqualTo(2000);
    assertThat(single.getTimeout()).isEqualTo(1500);
    assertThat(single.getConnectionPoolSize()).isEqualTo(8);
    assertThat(single.getConnectionMinimumIdleSize()).isEqualTo(1);
    assertThat(single.getRetryAttempts()).isZero();
  }

  @Test
  void omittedPasswordDoesNotSendEmptyAuthentication() {
    Config config = new RedissonConfiguration().connectionConfiguration(new MockEnvironment());
    assertThat(config.getPassword()).isNull();
    assertThat(config.useSingleServer().getAddress()).isEqualTo("redis://127.0.0.1:6379");
  }

  @Test
  void invalidConnectionBoundsFailBeforeCreatingNetworkClient() {
    RedissonConfiguration configuration = new RedissonConfiguration();
    MockEnvironment invalidPort = new MockEnvironment().withProperty("spring.data.redis.port", "0");
    MockEnvironment invalidTimeout =
        new MockEnvironment().withProperty("spring.data.redis.timeout", "0ms");
    assertThatThrownBy(() -> configuration.connectionConfiguration(invalidPort))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> configuration.connectionConfiguration(invalidTimeout))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void sessionStorageUsesOfficialDaoAndTheSameStringClient() {
    SaTokenDaoForRedisson dao = new RedissonConfiguration().saTokenDao(redis);
    assertThat(dao.redissonClient).isSameAs(redis);
    assertThat(dao.codec).isSameAs(StringCodec.INSTANCE);
  }

  private void allowLimiters() {
    when(redis.getRateLimiter(startsWith("donts:login:rate:address:"))).thenReturn(address);
    when(redis.getRateLimiter(startsWith("donts:login:rate:account:"))).thenReturn(account);
    when(address.tryAcquire()).thenReturn(true);
    when(account.tryAcquire()).thenReturn(true);
  }

  private static void assertRateLimited(ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.RATE_LIMITED));
  }
}
