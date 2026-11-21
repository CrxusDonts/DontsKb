package com.donts.backend.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.application.IdentityService;
import com.donts.backend.identity.application.device.DeviceAuthorizationService;
import com.donts.backend.identity.application.port.LoginThrottle;
import com.donts.backend.identity.application.port.SessionGateway;
import com.donts.backend.identity.domain.model.Account;
import com.donts.backend.identity.domain.repository.AccountRepository;
import com.donts.backend.identity.interfaces.http.dto.LoginRequest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

class IdentityFlowTest {
  /**
   * 模拟账号读写。
   */
  private final AccountRepository accounts = mock(AccountRepository.class);

  /**
   * 模拟会话，快速测试无需连接 Redis。
   */
  private final SessionGateway sessions = mock(SessionGateway.class);

  /**
   * 模拟登录限流。
   */
  private final LoginThrottle throttle = mock(LoginThrottle.class);

  /**
   * 测试使用真实 BCrypt 算法，降低成本参数以加快本地回归。
   */
  private final PasswordEncoder encoder = new BCryptPasswordEncoder(4);

  /**
   * 模拟设备撤销；数据库和 Redis 的协作另有集成测试。
   */
  private final DeviceAuthorizationService devices = mock(DeviceAuthorizationService.class);

  /**
   * 被测认证服务。
   */
  private final IdentityService service =
      new IdentityService(accounts, sessions, throttle, encoder, Clock.systemUTC(), devices);

  @Test
  void loginRequestPreservesItsWireFieldsAndHidesThePasswordInDiagnostics() {
    String json = "{\"username\":\"alice\",\"password\":\"test-only-login-secret\"}";
    LoginRequest request = JsonUtils.fromJson(json, LoginRequest.class);
    assertThat(JsonUtils.toJson(request)).isEqualTo(json);
    assertThat(request.toString()).contains("REDACTED").doesNotContain(request.password());
  }

  @Test
  void authenticatesNormalizedUsernameAndIssuesServerSession() {
    Account account = new Account("alice-id", "alice", encoder.encode("a-long-test-password"));
    when(accounts.findByUsername("alice")).thenReturn(Optional.of(account));
    when(sessions.login("alice-id")).thenReturn("opaque-token");
    assertThat(service.login(" ALICE ", "a-long-test-password", "127.0.0.1").token())
        .isEqualTo("opaque-token");
  }

  @Test
  void initializesAndAuthenticatesNormalizedEmailStyleUsername() {
    String password = "test-only-email-password";
    var user = service.initialize(" Owner@Example.Test ", password);
    assertThat(user.username()).isEqualTo("owner@example.test");
    var inserted = ArgumentCaptor.forClass(Account.class);
    verify(accounts).insert(inserted.capture());
    Account account = inserted.getValue();
    assertThat(encoder.matches(password, account.passwordHash())).isTrue();
    when(accounts.findByUsername("owner@example.test")).thenReturn(Optional.of(account));
    when(sessions.login(account.id())).thenReturn("test-only-email-token");
    assertThat(service.login(" OWNER@EXAMPLE.TEST ", password, "127.0.0.1").token())
        .isEqualTo("test-only-email-token");
    assertThatThrownBy(() -> service.initialize("owner@example.test", password))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.ACCOUNT_EXISTS));
  }

  @Test
  void emailStyleUsernameRetainsCharacterLengthAndInitializationPasswordRules() {
    for (String username : new String[] {"@owner.test", "ab", "a".repeat(65), "a+b@example.test"}) {
      assertThatThrownBy(() -> service.initialize(username, "test-only-email-password"))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }
    assertThatThrownBy(() -> service.initialize("owner@example.test", "short-test"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    verify(accounts, never()).insert(any());
  }

  @Test
  void wrongPasswordNeverCreatesSession() {
    when(accounts.findByUsername("alice"))
        .thenReturn(
            Optional.of(new Account("alice-id", "alice", encoder.encode("a-long-test-password"))));
    assertThatThrownBy(() -> service.login("alice", "wrong-password", "127.0.0.1"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_CREDENTIALS));
    verify(sessions, never()).login(anyString());
  }

  @Test
  void unknownAccountUsesSamePublicCredentialError() {
    when(accounts.findByUsername("nobody")).thenReturn(Optional.empty());
    assertThatThrownBy(() -> service.login("nobody", "a-long-test-password", "127.0.0.1"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_CREDENTIALS));
    verify(sessions, never()).login(anyString());
  }

  @Test
  void initialAccountNeverOverwritesExistingCredentials() {
    when(accounts.findByUsername("alice"))
        .thenReturn(Optional.of(new Account("a", "alice", "hash")));
    assertThatThrownBy(() -> service.initialize("alice", "a-long-test-password"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.ACCOUNT_EXISTS));
    verify(accounts, never()).insert(any());
  }

  @Test
  void slidingRenewalExtendsWebSessionOnlyBelowThreshold() {
    Instant now = Instant.parse("2026-11-21T00:00:00Z");
    IdentityService fixedService =
        new IdentityService(
            accounts, sessions, throttle, encoder, Clock.fixed(now, ZoneOffset.UTC), devices);

    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS + 1);
    assertThat(fixedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, never()).renewCurrent(anyLong());

    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS);
    when(sessions.currentDeviceId()).thenReturn(null);
    when(sessions.renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS)).thenReturn(true);
    Optional<Instant> renewed = fixedService.renewCurrentSessionIfNeeded();
    assertThat(renewed).contains(now.plusSeconds(IdentityService.SESSION_TIMEOUT_SECONDS));
    verify(sessions).renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS);
  }

  @Test
  void slidingRenewalExtendsActiveDeviceSessionAndSkipsRevokedDevice() {
    Instant now = Instant.parse("2026-11-21T00:00:00Z");
    Instant expectedExpiry = now.plusSeconds(IdentityService.SESSION_TIMEOUT_SECONDS);
    IdentityService fixedService =
        new IdentityService(
            accounts, sessions, throttle, encoder, Clock.fixed(now, ZoneOffset.UTC), devices);

    when(sessions.remainingSeconds()).thenReturn(600L);
    when(sessions.currentUserId()).thenReturn("owner");
    when(sessions.currentDeviceId()).thenReturn("dev-1");
    when(devices.extendSessionExpiry("owner", "dev-1", expectedExpiry))
        .thenReturn(Optional.of(expectedExpiry));
    when(sessions.renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS)).thenReturn(true);

    assertThat(fixedService.renewCurrentSessionIfNeeded()).contains(expectedExpiry);
    verify(sessions).renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS);

    clearInvocations(sessions);
    when(sessions.remainingSeconds()).thenReturn(600L);
    when(sessions.currentDeviceId()).thenReturn("dev-revoked");
    when(devices.extendSessionExpiry("owner", "dev-revoked", expectedExpiry))
        .thenReturn(Optional.empty());

    assertThat(fixedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, never()).renewCurrent(anyLong());
  }

  @Test
  void slidingRenewalSkipsPttlInsideShortWindowAndResumesAtThreshold() {
    AtomicReference<Instant> current = new AtomicReference<>(Instant.parse("2026-11-21T00:00:00Z"));
    Clock mutableClock = mutableClock(current);
    IdentityService timedService =
        new IdentityService(accounts, sessions, throttle, encoder, mutableClock, devices);

    when(sessions.currentTokenDigest()).thenReturn("token-digest-1");
    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS + 3600);
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(1)).remainingSeconds();

    // 10 分钟窗口内跳过 Redis PTTL 探活。
    current.set(current.get().plusSeconds(IdentityService.MAX_RENEW_CHECK_SKIP_SECONDS - 1));
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(1)).remainingSeconds();

    // 到达窗口后重新探活；距离阈值仅剩 120 秒时，下次跳过窗口不得超过 120 秒。
    current.set(current.get().plusSeconds(1));
    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS + 120);
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(2)).remainingSeconds();

    current.set(current.get().plusSeconds(119));
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(2)).remainingSeconds();

    // 到达续期阈值后立即触发 30 天滑动续期，并清除节流项。
    current.set(current.get().plusSeconds(1));
    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS);
    when(sessions.currentDeviceId()).thenReturn(null);
    when(sessions.renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS)).thenReturn(true);
    Optional<Instant> renewed = timedService.renewCurrentSessionIfNeeded();
    assertThat(renewed)
        .contains(current.get().plusSeconds(IdentityService.SESSION_TIMEOUT_SECONDS));
    verify(sessions, times(3)).remainingSeconds();
    verify(sessions).renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS);

    // 续期后已清除节流项，下一次调用再次读取真实 TTL。
    when(sessions.remainingSeconds()).thenReturn(IdentityService.SESSION_TIMEOUT_SECONDS);
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(4)).remainingSeconds();
  }

  @Test
  void logoutClearsRenewalCheckCacheAndRequestCacheForWebAndDeviceSessions() {
    Instant now = Instant.parse("2026-11-21T00:00:00Z");
    IdentityService fixedService =
        new IdentityService(
            accounts, sessions, throttle, encoder, Clock.fixed(now, ZoneOffset.UTC), devices);

    when(sessions.currentTokenDigest()).thenReturn("web-digest");
    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS + 3600);
    assertThat(fixedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(1)).remainingSeconds();

    when(sessions.currentDeviceId()).thenReturn(null);
    fixedService.logout();
    verify(sessions).logout();
    verify(sessions).clearCurrentRequestCache();

    // 登出清除了续期节流表，后续调用不会命中旧缓存。
    assertThat(fixedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(2)).remainingSeconds();

    when(sessions.currentTokenDigest()).thenReturn("device-digest");
    when(sessions.currentUserId()).thenReturn("owner");
    when(sessions.currentDeviceId()).thenReturn("dev-1");
    assertThat(fixedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(3)).remainingSeconds();

    fixedService.logout();
    verify(devices).revoke("owner", "dev-1");
    verify(sessions, times(2)).clearCurrentRequestCache();

    assertThat(fixedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(4)).remainingSeconds();
  }

  @Test
  void slidingRenewalDeduplicatesPerTokenDigestWithinCooldownAndTreatsStaleSessionAsUnrenewed() {
    AtomicReference<Instant> current = new AtomicReference<>(Instant.parse("2026-11-21T00:00:00Z"));
    Clock mutableClock = mutableClock(current);
    IdentityService timedService =
        new IdentityService(accounts, sessions, throttle, encoder, mutableClock, devices);

    when(sessions.currentTokenDigest()).thenReturn("digest-cooldown");
    when(sessions.remainingSeconds()).thenReturn(IdentityService.RENEW_THRESHOLD_SECONDS);
    when(sessions.currentDeviceId()).thenReturn(null);
    when(sessions.renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS)).thenReturn(true);

    // 冷却窗口内同令牌重复续期应去重：仅执行一次 renewCurrent。
    assertThat(timedService.renewCurrentSessionIfNeeded())
        .contains(current.get().plusSeconds(IdentityService.SESSION_TIMEOUT_SECONDS));
    current.set(current.get().plusSeconds(IdentityService.RENEW_COOLDOWN_SECONDS - 1));
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(1)).renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS);

    // 超过冷却窗口后再次续期，若会话在并发竞态中已失效返回 false，则返回 empty 且不锁死重试。
    current.set(current.get().plusSeconds(1));
    when(sessions.renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS)).thenReturn(false);
    assertThat(timedService.renewCurrentSessionIfNeeded()).isEmpty();
    verify(sessions, times(2)).renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS);

    when(sessions.renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS)).thenReturn(true);
    assertThat(timedService.renewCurrentSessionIfNeeded())
        .contains(current.get().plusSeconds(IdentityService.SESSION_TIMEOUT_SECONDS));
    verify(sessions, times(3)).renewCurrent(IdentityService.SESSION_TIMEOUT_SECONDS);
  }

  private static Clock mutableClock(AtomicReference<Instant> current) {
    return new Clock() {
      @Override
      public ZoneId getZone() {
        return ZoneOffset.UTC;
      }

      @Override
      public Clock withZone(ZoneId zone) {
        return this;
      }

      @Override
      public Instant instant() {
        return current.get();
      }
    };
  }
}
