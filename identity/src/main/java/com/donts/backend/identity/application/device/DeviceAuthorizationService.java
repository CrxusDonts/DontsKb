package com.donts.backend.identity.application.device;

import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.IdentityApi.LoginResult;
import com.donts.backend.identity.api.IdentityApi.UserView;
import com.donts.backend.identity.application.device.dto.DeviceDecision;
import com.donts.backend.identity.application.device.dto.DeviceGrant;
import com.donts.backend.identity.application.device.dto.DeviceInspection;
import com.donts.backend.identity.application.device.dto.DevicePollResult;
import com.donts.backend.identity.application.device.dto.DeviceSessionView;
import com.donts.backend.identity.domain.device.model.DeviceAuthorization;
import com.donts.backend.identity.domain.device.model.DeviceSession;
import com.donts.backend.identity.domain.device.model.DeviceState;
import com.donts.backend.identity.domain.device.repository.DeviceAuthorizationRepository;
import com.donts.backend.identity.domain.model.Account;
import com.donts.backend.identity.domain.repository.AccountRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
@RequiredArgsConstructor
@Slf4j
public class DeviceAuthorizationService {
  /**
   * 挑战状态与可管理设备元数据的原子持久化边界。
   */
  private final DeviceAuthorizationRepository store;

  /**
   * 只按可信批准账号读取当前身份，不接受设备自报owner。
   */
  private final AccountRepository accounts;

  /**
   * 官方Sa-Token会话发放与按设备撤销。
   */
  private final DeviceSessionGateway sessions;

  /**
   * 基于可信地址/账号的共享Redisson限流。
   */
  private final IdentityRequestThrottle throttle;

  /**
   * 管理员明确配置的前端origin，不信任请求Host或转发头。
   */
  private final DeviceIdentityProperties properties;

  /**
   * 授权过期、轮询及设备到期的业务时钟。
   */
  private final Clock clock;

  /**
   * JDK成熟安全随机源，代码生成不使用时间或UUID充当秘密。
   */
  private final SecureRandom random = new SecureRandom();

  /**
   * 人类确认代码排除容易混淆的I、O、0、1。
   */
  private static final String USER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  /**
   * 挑战有效10分钟，单位秒。
   */
  private static final int CHALLENGE_SECONDS = 600;

  /**
   * 每个挑战最小轮询间隔，单位秒。
   */
  private static final int POLL_SECONDS = 5;

  /**
   * 与普通不透明Bearer相同的12小时有效期，单位秒，不伪造刷新凭据。
   */
  private static final long SESSION_SECONDS = 43_200;

  @Transactional
  public DeviceGrant authorize(String displayName, String remoteAddress) {
    throttle.checkPerMinute("device-authorize", remoteAddress, 10);
    String name = displayName == null ? "" : displayName.strip();
    if (name.isEmpty()
        || name.codePointCount(0, name.length()) > 100
        || name.codePoints().anyMatch(Character::isISOControl)
        || !StandardCharsets.UTF_8.newEncoder().canEncode(name)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    byte[] secret = new byte[32];
    random.nextBytes(secret);
    String deviceCode = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
    StringBuilder code = new StringBuilder(8);
    for (int index = 0; index < 8; index++) {
      code.append(USER_ALPHABET.charAt(random.nextInt(USER_ALPHABET.length())));
    }
    String userCode = code.substring(0, 4) + "-" + code.substring(4);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    DeviceAuthorization request =
        new DeviceAuthorization(
            UUID.randomUUID().toString(),
            digest(deviceCode),
            digest(code.toString()),
            name,
            DeviceState.PENDING,
            null,
            now,
            now.plusSeconds(CHALLENGE_SECONDS),
            null);
    if (!store.insertRequest(request)) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String verification = properties.appOrigin() + "/authorize-device";
    return new DeviceGrant(
        deviceCode,
        userCode,
        verification,
        verification + "?user_code=" + userCode,
        CHALLENGE_SECONDS,
        POLL_SECONDS);
  }

  @Transactional(readOnly = true)
  public DeviceInspection inspect(String ownerId, String userCode) {
    throttle.checkPerMinute("device-inspect", ownerId, 30);
    DeviceAuthorization request =
        store
            .findByUserHash(digest(normalizeUserCode(userCode)))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (request.ownerId() != null && !request.ownerId().equals(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String status =
        request.expiresAt().isAfter(clock.instant()) ? request.state().getCode() : "expired";
    return new DeviceInspection(
        request.displayName(), status, request.createdAt(), request.expiresAt());
  }

  @Transactional
  public DeviceDecision decide(String ownerId, String userCode, String decision) {
    if (!"allow".equals(decision) && !"deny".equals(decision)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    throttle.checkPerMinute("device-decision", ownerId, 20);
    DeviceAuthorization current =
        store
            .lockByUserHash(digest(normalizeUserCode(userCode)))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    DeviceAuthorization changed =
        current.decide(ownerId, "allow".equals(decision), clock.instant());
    store.saveRequest(changed);
    return new DeviceDecision(changed.state().getCode());
  }

  @Transactional
  public DevicePollResult poll(String deviceCode, String remoteAddress) {
    if (deviceCode == null || !deviceCode.matches("[A-Za-z0-9_-]{43}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    throttle.checkPerMinute("device-token", remoteAddress, 60);
    DeviceAuthorization current =
        store
            .lockByDeviceHash(digest(deviceCode))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (!current.expiresAt().isAfter(now)) {
      return new DevicePollResult(null, ErrorCode.DEVICE_AUTHORIZATION_EXPIRED);
    }
    if (current.state() == DeviceState.CONSUMED) {
      return new DevicePollResult(null, ErrorCode.DEVICE_AUTHORIZATION_CONSUMED);
    }
    if (current.state() == DeviceState.DENIED) {
      return new DevicePollResult(null, ErrorCode.DEVICE_AUTHORIZATION_DENIED);
    }
    if (current.lastPolledAt() != null
        && Duration.between(current.lastPolledAt(), now).getSeconds() < POLL_SECONDS) {
      return new DevicePollResult(null, ErrorCode.SLOW_DOWN);
    }
    // 等待结果作为返回值交给HTTP边界，事务先提交轮询时刻，避免抛异常回滚限流窗口。
    if (current.state() == DeviceState.PENDING) {
      store.saveRequest(current.polled(now));
      return new DevicePollResult(null, ErrorCode.AUTHORIZATION_PENDING);
    }
    String owner = current.ownerId();
    if (!store.lockOwner(owner)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (store.activeSessions(owner, now) >= 100) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }
    Account account =
        accounts
            .findById(owner)
            .orElseThrow(() -> new BusinessException(ErrorCode.UNAUTHENTICATED));
    String id = UUID.randomUUID().toString();
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
              if (status != TransactionSynchronization.STATUS_COMMITTED) {
                revokeUnconfirmed(owner, id);
              }
            }
          });
    }
    try {
      // 会话只进入Redis；PG仅记设备UUID和时间。PG失败或最终提交回滚时撤销未确认会话。
      String token = sessions.issue(owner, id, SESSION_SECONDS);
      Instant expiresAt = now.plusSeconds(SESSION_SECONDS);
      store.insertSession(
          new DeviceSession(id, owner, current.displayName(), now, expiresAt, null));
      store.saveRequest(current.consume(now));
      return new DevicePollResult(
          new LoginResult(
              token, "Bearer", expiresAt, new UserView(account.id(), account.username())),
          null);
    } catch (RuntimeException failure) {
      revokeUnconfirmed(owner, id);
      throw failure;
    }
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PageResult<DeviceSessionView> list(String ownerId, int page, int pageSize) {
    if (page < 1 || page > 1_000_000 || pageSize < 1 || pageSize > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    long total = store.countOwnedSessions(ownerId);
    List<DeviceSessionView> items =
        store.listOwnedSessions(ownerId, pageSize, (long) (page - 1) * pageSize).stream()
            .map(
                value ->
                    new DeviceSessionView(
                        value.id(),
                        value.clientName(),
                        value.createdAt(),
                        value.expiresAt(),
                        value.revokedAt()))
            .toList();
    return new PageResult<>(items, total, page, pageSize);
  }

  @Transactional
  public void revoke(String ownerId, String deviceId) {
    String id;
    try {
      if (deviceId == null || deviceId.length() != 36) {
        throw new IllegalArgumentException("Invalid UUID");
      }
      id = UUID.fromString(deviceId).toString();
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    DeviceSession session =
        store
            .lockOwnedSession(ownerId, id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (session.revokedAt() == null) {
      sessions.revoke(ownerId, id);
      store.revokeSession(ownerId, id, clock.instant().truncatedTo(ChronoUnit.MICROS));
    }
  }

  private String normalizeUserCode(String input) {
    if (input == null || input.length() > 16) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String code = input.strip().replace("-", "").toUpperCase(Locale.ROOT);
    if (!code.matches("[A-Z2-9]{8}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return code;
  }

  private String digest(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("JDK SHA-256 unavailable", unavailable);
    }
  }

  private void revokeUnconfirmed(String owner, String id) {
    try {
      sessions.revoke(owner, id);
    } catch (RuntimeException unavailable) {
      log.warn("未确认设备会话撤销失败，异常类别：{}", unavailable.getClass().getSimpleName());
    }
  }
}
