package com.donts.backend.identity.device;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.application.device.DeviceAuthorizationService;
import com.donts.backend.identity.application.device.dto.DeviceGrant;
import com.donts.backend.identity.application.device.dto.DeviceIdentityProperties;
import com.donts.backend.identity.application.device.dto.DevicePollResult;
import com.donts.backend.identity.application.device.dto.DeviceSessionView;
import com.donts.backend.identity.application.device.port.DeviceSessionGateway;
import com.donts.backend.identity.application.device.port.IdentityRequestThrottle;
import com.donts.backend.identity.domain.device.model.DeviceAuthorization;
import com.donts.backend.identity.domain.device.model.DeviceDecisionAction;
import com.donts.backend.identity.domain.device.model.DeviceSession;
import com.donts.backend.identity.domain.device.model.DeviceState;
import com.donts.backend.identity.domain.device.repository.DeviceAuthorizationRepository;
import com.donts.backend.identity.domain.model.Account;
import com.donts.backend.identity.domain.repository.AccountRepository;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceAuthorizationRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceDecisionRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceInspectionRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceTokenRequest;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class DeviceAuthorizationFlowTest {
  /**
   * 固定测试时间，避免轮询和过期测试实际等待。
   */
  private static final Instant NOW = Instant.parse("2026-11-07T00:00:00Z");

  /**
   * 模拟授权状态读写。
   */
  private final DeviceAuthorizationRepository store = mock(DeviceAuthorizationRepository.class);

  /**
   * 模拟已批准授权的账号查询。
   */
  private final AccountRepository accounts = mock(AccountRepository.class);

  /**
   * 模拟会话创建和按设备撤销。
   */
  private final DeviceSessionGateway sessions = mock(DeviceSessionGateway.class);

  /**
   * 模拟 Redis 限流。
   */
  private final IdentityRequestThrottle throttle = mock(IdentityRequestThrottle.class);

  /**
   * 可手动推进的测试时钟。
   */
  private final Clock clock = mock(Clock.class);

  /**
   * 保存测试生成的授权状态，供模拟读写使用。
   */
  private final AtomicReference<DeviceAuthorization> request = new AtomicReference<>();

  /**
   * 被测设备授权服务。
   */
  private final DeviceAuthorizationService service =
      new DeviceAuthorizationService(
          store,
          accounts,
          sessions,
          throttle,
          new DeviceIdentityProperties("http://localhost:5173"),
          clock);

  @BeforeEach
  void boundaries() {
    when(clock.instant()).thenReturn(NOW);
    when(store.insertRequest(any()))
        .thenAnswer(
            call -> {
              request.set(call.getArgument(0));
              return true;
            });
    doAnswer(
            call -> {
              request.set(call.getArgument(0));
              return null;
            })
        .when(store)
        .saveRequest(any());
    when(store.lockByDeviceHash(anyString()))
        .thenAnswer(
            call ->
                request.get() != null && request.get().deviceHash().equals(call.getArgument(0))
                    ? Optional.of(request.get())
                    : Optional.empty());
    when(store.findByUserHash(anyString()))
        .thenAnswer(
            call ->
                request.get() != null && request.get().userHash().equals(call.getArgument(0))
                    ? Optional.of(request.get())
                    : Optional.empty());
    when(store.lockByUserHash(anyString()))
        .thenAnswer(
            call ->
                request.get() != null && request.get().userHash().equals(call.getArgument(0))
                    ? Optional.of(request.get())
                    : Optional.empty());
    when(store.lockOwner("owner")).thenReturn(true);
    when(accounts.findById("owner"))
        .thenReturn(Optional.of(new Account("owner", "alice", "unused-test-hash")));
    when(sessions.issue(eq("owner"), anyString(), eq(2_592_000L)))
        .thenReturn("issued-session-secret");
  }

  @Test
  void deviceHttpRequestsRoundTripWithoutExposingConfirmationCodesInDiagnostics() {
    String deviceCode = "x".repeat(43);
    String userCode = "ABCD-EFGH";
    DeviceTokenRequest token = new DeviceTokenRequest(deviceCode);
    assertThat(JsonUtils.toJson(token)).isEqualTo("{\"deviceCode\":\"" + deviceCode + "\"}");
    for (Object payload :
        List.of(
            new DeviceAuthorizationRequest("CLI"),
            token,
            new DeviceInspectionRequest(userCode),
            new DeviceDecisionRequest(userCode, "allow"))) {
      String json = JsonUtils.toJson(payload);
      assertThat(JsonUtils.fromJson(json, payload.getClass())).isEqualTo(payload);
      assertThat(payload.toString()).doesNotContain(deviceCode, userCode);
    }
  }

  @Test
  void issuesRandomCodesButPersistsOnlyDigestsAndNeverPutsDeviceCredentialInUrls() {
    DeviceGrant grant = service.authorize("  我的CLI  ", "127.0.0.1");
    assertThat(grant.deviceCode()).matches("[A-Za-z0-9_-]{43}");
    assertThat(grant.userCode()).matches("[A-Z2-9]{4}-[A-Z2-9]{4}");
    assertThat(grant.verificationUri()).isEqualTo("http://localhost:5173/authorize-device");
    assertThat(grant.verificationUriComplete())
        .contains(grant.userCode())
        .doesNotContain(grant.deviceCode());
    assertThat(grant.toString()).doesNotContain(grant.deviceCode());
    assertThat(request.get().deviceHash()).hasSize(64).isNotEqualTo(grant.deviceCode());
    assertThat(request.get().userHash()).hasSize(64).doesNotContain(grant.userCode());
    assertThat(service.inspect("owner", grant.userCode()).displayName()).isEqualTo("我的CLI");
    verify(sessions, never()).issue(any(), any(), anyLong());
  }

  @Test
  void pollingPersistsWindowAndConsumesOnlyAfterTrustedApproval() {
    DeviceGrant grant = service.authorize("CLI", "127.0.0.1");
    assertThat(service.poll(grant.deviceCode(), "127.0.0.1").failure())
        .isEqualTo(ErrorCode.AUTHORIZATION_PENDING);
    when(clock.instant()).thenReturn(NOW.plusSeconds(1));
    assertThat(service.poll(grant.deviceCode(), "127.0.0.1").failure())
        .isEqualTo(ErrorCode.SLOW_DOWN);
    assertThat(service.decide("owner", grant.userCode(), "allow").status()).isEqualTo("approved");
    assertError(ErrorCode.NOT_FOUND, () -> service.inspect("outsider", grant.userCode()));
    when(clock.instant()).thenReturn(NOW.plusSeconds(6));
    DevicePollResult approved = service.poll(grant.deviceCode(), "127.0.0.1");
    assertThat(approved.failure()).isNull();
    assertThat(approved.credentials().token()).isEqualTo("issued-session-secret");
    assertThat(approved.credentials().user().id()).isEqualTo("owner");
    assertThat(approved.credentials().expiresAt()).isEqualTo(NOW.plusSeconds(2_592_006));
    assertThat(approved.toString()).doesNotContain("issued-session-secret");
    assertThat(service.poll(grant.deviceCode(), "127.0.0.1").failure())
        .isEqualTo(ErrorCode.DEVICE_AUTHORIZATION_CONSUMED);
    ArgumentCaptor<DeviceSession> metadata = ArgumentCaptor.forClass(DeviceSession.class);
    verify(store).insertSession(metadata.capture());
    assertThat(metadata.getValue().clientName()).isEqualTo("CLI");
    verify(sessions).issue("owner", metadata.getValue().id(), 2_592_000);
  }

  @Test
  void deniedExpiredOrMissingGrantsNeverIssueSessions() {
    DeviceGrant grant = service.authorize("CLI", "127.0.0.1");
    assertThat(service.decide("owner", grant.userCode(), "deny").status()).isEqualTo("denied");
    assertThat(service.poll(grant.deviceCode(), "127.0.0.1").failure())
        .isEqualTo(ErrorCode.DEVICE_AUTHORIZATION_DENIED);
    when(clock.instant()).thenReturn(NOW.plusSeconds(601));
    assertThat(service.poll(grant.deviceCode(), "127.0.0.1").failure())
        .isEqualTo(ErrorCode.DEVICE_AUTHORIZATION_EXPIRED);
    assertError(ErrorCode.NOT_FOUND, () -> service.poll("x".repeat(43), "127.0.0.1"));
    assertError(ErrorCode.INVALID_INPUT, () -> service.authorize("  ", "127.0.0.1"));
    assertError(
        ErrorCode.INVALID_INPUT, () -> service.decide("owner", grant.userCode(), "unknown"));
    verify(sessions, never()).issue(any(), any(), anyLong());
  }

  @Test
  void domainConsumesOnlyAnUnexpiredApprovalWithATrustedOwner() {
    service.authorize("CLI", "127.0.0.1");
    DeviceAuthorization pending = request.get();
    for (DeviceState state :
        List.of(DeviceState.PENDING, DeviceState.DENIED, DeviceState.CONSUMED)) {
      DeviceAuthorization unauthorized =
          new DeviceAuthorization(
              pending.id(),
              pending.deviceHash(),
              pending.userHash(),
              pending.displayName(),
              state,
              "owner",
              pending.createdAt(),
              pending.expiresAt(),
              null);
      assertError(ErrorCode.INVALID_INPUT, () -> unauthorized.consume(NOW));
    }
    DeviceAuthorization ownerless =
        new DeviceAuthorization(
            pending.id(),
            pending.deviceHash(),
            pending.userHash(),
            pending.displayName(),
            DeviceState.APPROVED,
            null,
            pending.createdAt(),
            pending.expiresAt(),
            null);
    assertError(ErrorCode.INVALID_INPUT, () -> ownerless.consume(NOW));

    DeviceAuthorization approved = pending.decide("owner", DeviceDecisionAction.ALLOW, NOW);
    assertError(
        ErrorCode.DEVICE_AUTHORIZATION_EXPIRED, () -> approved.consume(approved.expiresAt()));
    DeviceAuthorization consumed = approved.consume(NOW.plusSeconds(1));
    assertThat(consumed.state()).isEqualTo(DeviceState.CONSUMED);
    assertThat(consumed.ownerId()).isEqualTo("owner");
    assertThat(consumed.lastPolledAt()).isEqualTo(NOW.plusSeconds(1));
    assertThat(pending.polled(NOW).state()).isEqualTo(DeviceState.PENDING);
  }

  @Test
  void storageFailureRevokesTheUnconfirmedSaTokenDeviceSession() {
    DeviceGrant grant = service.authorize("CLI", "127.0.0.1");
    service.decide("owner", grant.userCode(), "allow");
    doThrow(new IllegalStateException("test-only metadata failure"))
        .when(store)
        .insertSession(any());
    String deviceCode = grant.deviceCode();
    assertThatThrownBy(() -> service.poll(deviceCode, "127.0.0.1"))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("test-only metadata failure");
    ArgumentCaptor<String> id = ArgumentCaptor.forClass(String.class);
    verify(sessions).issue(eq("owner"), id.capture(), eq(2_592_000L));
    verify(sessions).revoke("owner", id.getValue());
  }

  @Test
  void listsRealOwnedSessionPagesAndRevokesOnlyTheRequestedOwnerDevice() {
    DeviceSession session =
        new DeviceSession(
            "11111111-1111-4111-8111-111111111111",
            "owner",
            "CLI",
            NOW,
            NOW.plusSeconds(2_592_000),
            null);
    when(store.countOwnedSessions("owner")).thenReturn(1L);
    when(store.listOwnedSessions("owner", 20, 0)).thenReturn(List.of(session));
    PageResult<DeviceSessionView> page = service.list("owner", 1, 20);
    assertThat(page.total()).isEqualTo(1);
    assertThat(page.items().getFirst().clientName()).isEqualTo("CLI");
    when(store.lockOwnedSession("owner", session.id())).thenReturn(Optional.of(session));
    service.revoke("owner", session.id());
    verify(sessions).revoke("owner", session.id());
    verify(store).revokeSession("owner", session.id(), NOW);
    assertError(ErrorCode.NOT_FOUND, () -> service.revoke("outsider", session.id()));
    assertError(ErrorCode.INVALID_INPUT, () -> service.list("owner", 0, 20));
  }

  @Test
  void extendsActiveDeviceSessionExpiryOnlyWhenStoreConfirmsUpdate() {
    Instant nextExpiry = NOW.plusSeconds(2_592_000);
    when(store.extendSessionExpiry("owner", "dev-1", nextExpiry)).thenReturn(true);
    assertThat(service.extendSessionExpiry("owner", "dev-1", nextExpiry)).contains(nextExpiry);
    when(store.extendSessionExpiry("owner", "dev-revoked", nextExpiry)).thenReturn(false);
    assertThat(service.extendSessionExpiry("owner", "dev-revoked", nextExpiry)).isEmpty();
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
