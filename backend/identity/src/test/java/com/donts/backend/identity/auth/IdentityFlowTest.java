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
import java.time.ZoneOffset;
import java.util.Optional;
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
}
