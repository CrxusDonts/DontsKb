package com.donts.backend.identity.application;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.identity.application.device.DeviceAuthorizationService;
import com.donts.backend.identity.application.port.LoginThrottle;
import com.donts.backend.identity.application.port.SessionGateway;
import com.donts.backend.identity.domain.model.Account;
import com.donts.backend.identity.domain.repository.AccountRepository;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class IdentityService implements IdentityApi {
  /**
   * 活跃会话滑动续期后重置的目标有效期（30 天，单位秒）。
   */
  public static final long SESSION_TIMEOUT_SECONDS = DeviceAuthorizationService.SESSION_SECONDS;

  /**
   * 剩余有效期低于该阈值（15 天，单位秒）时触发服务端滑动续期，避免每次请求频繁写存储。
   */
  public static final long RENEW_THRESHOLD_SECONDS = SESSION_TIMEOUT_SECONDS / 2;

  /**
   * 远未到续期阈值时，单次进程内跳过 Redis PTTL 探活的最长窗口（10 分钟，单位秒）；绝不缓存鉴权结果。
   */
  public static final long MAX_RENEW_CHECK_SKIP_SECONDS = 600L;

  /**
   * 进程内续期探活节流表的最大条目数，防止海量短期令牌撑爆内存。
   */
  private static final int MAX_RENEW_CHECK_CACHE_SIZE = 4096;

  /**
   * 同令牌触发实际续期后的进程内短冷却期（秒），防止并发请求重复写 PG 与 Redis。
   */
  public static final long RENEW_COOLDOWN_SECONDS = 30L;

  /**
   * 仅记录令牌摘要对应的下次 PTTL 检查时刻，不缓存鉴权结果；续期或登出时清除。
   */
  private final ConcurrentHashMap<String, Instant> renewCheckAfter = new ConcurrentHashMap<>();

  /**
   * 令牌摘要维度的短冷却去重表，保证同一令牌在并发请求进入续期窗口时最多仅执行一次续期。
   */
  private final ConcurrentHashMap<String, RenewalClaim> renewCooldownUntil =
      new ConcurrentHashMap<>();

  /**
   * 账号持久化访问边界。
   */
  private final AccountRepository accounts;

  /**
   * 会话创建、读取与撤销能力。
   */
  private final SessionGateway sessions;

  /**
   * 共享登录速率限制，不依赖进程内计数。
   */
  private final LoginThrottle throttle;

  /**
   * 用于验证密码的摘要算法。
   */
  private final PasswordEncoder encoder;

  /**
   * 生成响应时间所用的可控业务时钟。
   */
  private final Clock clock;

  /**
   * 设备登出时撤销会话并记录撤销状态。
   */
  private final DeviceAuthorizationService devices;

  /**
   * 未知账号也执行相同成本的摘要验证，降低账号枚举的时序差异。
   */
  private final String dummyHash;

  public IdentityService(
      AccountRepository accounts,
      SessionGateway sessions,
      LoginThrottle throttle,
      PasswordEncoder encoder,
      Clock clock,
      DeviceAuthorizationService devices) {
    this.accounts = accounts;
    this.sessions = sessions;
    this.throttle = throttle;
    this.encoder = encoder;
    this.clock = clock;
    this.devices = devices;
    this.dummyHash = encoder.encode(UUID.randomUUID().toString());
  }

  @Override
  public LoginResult login(String username, String password, String remoteAddress) {
    // 1. 归一化账号并执行共享限流，拒绝超长输入，避免异常摘要开销。
    String normalized = normalizeUsername(username);
    throttle.check(normalized, remoteAddress);
    if (password == null
        || password.isEmpty()
        || password.getBytes(StandardCharsets.UTF_8).length > 72) {
      throw new BusinessException(ErrorCode.INVALID_CREDENTIALS);
    }

    // 2. 对存在和不存在的账号都验证摘要；错误不暴露账号是否存在。
    Optional<Account> found = accounts.findByUsername(normalized);
    String passwordHash = found.map(Account::passwordHash).orElse(dummyHash);
    boolean matches = encoder.matches(password, passwordHash);
    if (found.isEmpty() || !matches) {
      throw new BusinessException(ErrorCode.INVALID_CREDENTIALS);
    }

    // 3. 摘要验证成功后才创建会话，令牌由 Sa-Token 生成并存入 Redis。
    Account account = found.orElseThrow();
    String token = sessions.login(account.id());
    Instant issuedAt = clock.instant();
    long remainingSeconds = sessions.remainingSeconds();
    Instant expiresAt = issuedAt.plusSeconds(remainingSeconds);
    UserView user = new UserView(account.id(), account.username());
    return LoginResult.bearer(token, expiresAt, user);
  }

  @Override
  public UserView currentUser() {
    String userId = sessions.currentUserId();
    Account account =
        accounts
            .findById(userId)
            .orElseThrow(() -> new BusinessException(ErrorCode.UNAUTHENTICATED));
    return new UserView(account.id(), account.username());
  }

  @Override
  public void logout() {
    String tokenDigest = sessions.currentTokenDigest();
    try {
      String deviceId = sessions.currentDeviceId();
      if (deviceId == null) {
        sessions.logout();
      } else {
        // 从当前服务器会话取得设备绑定，不接受客户端自报设备或账号。
        devices.revoke(sessions.currentUserId(), deviceId);
      }
    } finally {
      if (tokenDigest != null) {
        renewCheckAfter.remove(tokenDigest);
        renewCooldownUntil.remove(tokenDigest);
      }
      sessions.clearCurrentRequestCache();
    }
  }

  @Override
  public Optional<Instant> renewCurrentSessionIfNeeded() {
    Instant now = clock.instant();
    String tokenDigest = sessions.currentTokenDigest();
    if (tokenDigest != null) {
      Instant nextCheckAt = renewCheckAfter.get(tokenDigest);
      if (nextCheckAt != null && now.isBefore(nextCheckAt)) {
        return Optional.empty();
      }
    }
    long remainingSeconds = sessions.remainingSeconds();
    if (remainingSeconds <= 0) {
      if (tokenDigest != null) {
        renewCheckAfter.remove(tokenDigest);
        renewCooldownUntil.remove(tokenDigest);
      }
      return Optional.empty();
    }
    if (remainingSeconds > RENEW_THRESHOLD_SECONDS) {
      if (tokenDigest != null) {
        long skipSeconds =
            Math.min(remainingSeconds - RENEW_THRESHOLD_SECONDS, MAX_RENEW_CHECK_SKIP_SECONDS);
        putRenewCheckAfter(tokenDigest, now.plusSeconds(skipSeconds), now);
      }
      return Optional.empty();
    }
    RenewalClaim claim = tokenDigest == null ? null : claimRenewalCooldown(tokenDigest, now);
    if (tokenDigest != null && claim == null) {
      return Optional.empty();
    }
    try {
      Instant newExpiresAt =
          now.truncatedTo(ChronoUnit.MICROS).plusSeconds(SESSION_TIMEOUT_SECONDS);
      String deviceId = sessions.currentDeviceId();
      if (deviceId != null) {
        Optional<Instant> extended =
            devices.extendSessionExpiry(sessions.currentUserId(), deviceId, newExpiresAt);
        if (extended.isEmpty()) {
          clearRenewalTrackingOnAbort(tokenDigest, claim);
          return Optional.empty();
        }
        newExpiresAt = extended.orElseThrow();
      }
      if (!sessions.renewCurrent(SESSION_TIMEOUT_SECONDS)) {
        clearRenewalTrackingOnAbort(tokenDigest, claim);
        return Optional.empty();
      }
      if (tokenDigest != null) {
        renewCheckAfter.remove(tokenDigest);
      }
      return Optional.of(newExpiresAt);
    } catch (RuntimeException error) {
      if (tokenDigest != null && claim != null) {
        renewCooldownUntil.remove(tokenDigest, claim);
      }
      throw error;
    }
  }

  private void clearRenewalTrackingOnAbort(String tokenDigest, RenewalClaim claim) {
    if (tokenDigest == null) {
      return;
    }
    renewCheckAfter.remove(tokenDigest);
    if (claim != null) {
      renewCooldownUntil.remove(tokenDigest, claim);
    }
  }

  private RenewalClaim claimRenewalCooldown(String tokenDigest, Instant now) {
    if (renewCooldownUntil.size() >= MAX_RENEW_CHECK_CACHE_SIZE
        && !renewCooldownUntil.containsKey(tokenDigest)) {
      renewCooldownUntil.entrySet().removeIf(entry -> !now.isBefore(entry.getValue().until()));
      if (renewCooldownUntil.size() >= MAX_RENEW_CHECK_CACHE_SIZE) {
        renewCooldownUntil.clear();
      }
    }
    Instant cooldownUntil = now.plusSeconds(RENEW_COOLDOWN_SECONDS);
    RenewalClaim candidate = new RenewalClaim(UUID.randomUUID().toString(), cooldownUntil);
    RenewalClaim[] acquired = new RenewalClaim[1];
    renewCooldownUntil.compute(
        tokenDigest,
        (key, existing) -> {
          if (existing != null && now.isBefore(existing.until())) {
            return existing;
          }
          acquired[0] = candidate;
          return candidate;
        });
    return acquired[0];
  }

  private record RenewalClaim(String attemptId, Instant until) {}

  private void putRenewCheckAfter(String tokenDigest, Instant nextCheckAt, Instant now) {
    if (renewCheckAfter.size() >= MAX_RENEW_CHECK_CACHE_SIZE
        && !renewCheckAfter.containsKey(tokenDigest)) {
      renewCheckAfter.entrySet().removeIf(entry -> !now.isBefore(entry.getValue()));
      if (renewCheckAfter.size() >= MAX_RENEW_CHECK_CACHE_SIZE) {
        renewCheckAfter.clear();
      }
    }
    renewCheckAfter.put(tokenDigest, nextCheckAt);
  }

  @Override
  @Transactional
  public UserView initialize(String username, String password) {
    // 本地维护入口只创建新账号，禁止覆盖已有摘要；数据库唯一约束处理并发初始化。
    String normalized = normalizeUsername(username);
    if (password == null
        || password.length() < 12
        || password.getBytes(StandardCharsets.UTF_8).length > 72) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (accounts.findByUsername(normalized).isPresent()) {
      throw new BusinessException(ErrorCode.ACCOUNT_EXISTS);
    }
    String accountId = UUID.randomUUID().toString();
    String passwordHash = encoder.encode(password);
    Account account = new Account(accountId, normalized, passwordHash);
    accounts.insert(account);
    return new UserView(account.id(), account.username());
  }

  private String normalizeUsername(String username) {
    if (username == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = username.strip().toLowerCase(Locale.ROOT);
    if (!normalized.matches("[a-z][a-z0-9_.@-]{2,63}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalized;
  }
}
