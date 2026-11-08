package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.upload.DirectUploadService;
import com.donts.backend.asset.application.upload.dto.AssetUploadInput;
import com.donts.backend.asset.application.upload.dto.AssetUploadTicket;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.model.DirectUploadStatus;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.model.UploadedObject;
import com.donts.backend.asset.domain.repository.DirectUploads;
import com.donts.backend.asset.domain.storage.DirectUploadStorage;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;

class DirectUploadFlowTest {
  /**
   * 原始已知字节，摘要使用独立的公开 SHA-256 测试向量。
   */
  private static final byte[] CONTENT = {97, 98, 99};

  /**
   * ASCII abc 的已知 SHA-256 摘要。
   */
  private static final String DIGEST =
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

  /**
   * 稳定客户端幂等标识，不参与随机资源键生成。
   */
  private static final String OPERATION = "6ae0383b-eab8-4aa9-95b7-33273d897729";

  /**
   * 固定可信确认时刻。
   */
  private final Instant now = Instant.parse("2026-11-08T00:00:00Z");

  /**
   * 数据库会话边界替身，不替换真实输入及完整性规则。
   */
  private final DirectUploads uploads = mock(DirectUploads.class);

  /**
   * 远程签名与 HEAD 边界替身。
   */
  private final DirectUploadStorage direct = mock(DirectUploadStorage.class);

  /**
   * 原始对象有界读取边界替身。
   */
  private final ObjectStorage storage = mock(ObjectStorage.class);

  /**
   * 被测真实上传用例。
   */
  private final DirectUploadService service =
      new DirectUploadService(uploads, direct, storage, Clock.fixed(now, ZoneOffset.UTC));

  @BeforeEach
  void configureStableReservationAndCapability() {
    when(uploads.reserve(anyString(), any(), any(), any()))
        .thenAnswer(
            call ->
                new DirectUpload(
                    call.getArgument(0),
                    call.getArgument(1),
                    DirectUploadStatus.PENDING,
                    call.getArgument(2)));
    when(direct.sign(any(), any()))
        .thenReturn(
            new SignedUpload(
                URI.create("https://store.example/object?signature=secret"),
                Map.of("If-None-Match", "*", "Content-Type", "text/plain")));
  }

  @Test
  void preparesStablePrivateCapabilityBeforeAnyObjectReadOrPublication() {
    AssetUploadTicket result = service.prepare("alice", input());
    assertThat(result.asset().size()).isEqualTo(3);
    assertThat(result.asset().sha256()).isEqualTo(DIGEST);
    assertThat(result.asset().createdAt()).isEqualTo(now);
    assertThat(result.status()).isEqualTo("pending");
    assertThat(result.method()).isEqualTo("PUT");
    assertThat(result.expiresAt()).isEqualTo(now.plusSeconds(600));
    ArgumentCaptor<Asset> asset = ArgumentCaptor.forClass(Asset.class);
    verify(uploads).reserve(eq(OPERATION), asset.capture(), eq(now.plusSeconds(600)), eq(now));
    assertThat(asset.getValue().ownerId()).isEqualTo("alice");
    assertThat(asset.getValue().objectKey()).startsWith("objects/").doesNotContain("file.txt");
    verify(direct).sign(asset.getValue(), Duration.ofMinutes(10));
    verifyNoInteractions(storage);
    verify(uploads, never()).complete(anyString(), anyString(), any());
  }

  @Test
  void rejectsInvalidPreparationBeforeReservingOrSigning() {
    assertError(ErrorCode.INVALID_INPUT, () -> service.prepare("alice", null));
    assertError(
        ErrorCode.INVALID_INPUT,
        () ->
            service.prepare("alice", new AssetUploadInput("not-a-uuid", "file", null, 0L, DIGEST)));
    assertError(
        ErrorCode.INVALID_INPUT,
        () ->
            service.prepare("alice", new AssetUploadInput(OPERATION, "../file", null, 0L, DIGEST)));
    assertError(
        ErrorCode.INVALID_INPUT,
        () ->
            service.prepare("alice", new AssetUploadInput(OPERATION, "file", null, null, DIGEST)));
    assertError(
        ErrorCode.INVALID_INPUT,
        () -> service.prepare("alice", new AssetUploadInput(OPERATION, "file", null, -1L, DIGEST)));
    assertError(
        ErrorCode.INVALID_INPUT,
        () ->
            service.prepare(
                "alice", new AssetUploadInput(OPERATION, "file", null, 3L, DIGEST.toUpperCase())));
    assertError(
        ErrorCode.PAYLOAD_TOO_LARGE,
        () ->
            service.prepare(
                "alice", new AssetUploadInput(OPERATION, "file", null, 6291457L, DIGEST)));
    verify(uploads, never()).reserve(anyString(), any(), any(), any());
    verify(direct, never()).sign(any(), any());
  }

  @Test
  void acceptsEmptyAndSixMiBPreparationWithoutAllocatingFileBytes() {
    assertThat(
            service
                .prepare("alice", new AssetUploadInput(OPERATION, "empty.bin", null, 0L, DIGEST))
                .asset()
                .size())
        .isZero();
    assertThat(
            service
                .prepare(
                    "alice", new AssetUploadInput(OPERATION, "max.bin", null, 6291456L, DIGEST))
                .asset()
                .size())
        .isEqualTo(6291456L);
  }

  @Test
  void resumingSessionSignsOnlyItsRemainingLifetime() {
    DirectUpload session = pending(now.plusSeconds(25));
    when(uploads.findOwned("alice", session.prepared().id())).thenReturn(Optional.of(session));
    AssetUploadTicket result = service.get("alice", session.prepared().id());
    assertThat(result.expiresAt()).isEqualTo(now.plusSeconds(25));
    verify(direct).sign(session.prepared(), Duration.ofSeconds(25));
  }

  @Test
  void subSecondRemainingLifetimeCannotIssueAnExpiredOrExtendedCapability() {
    DirectUpload session = pending(now.plusMillis(500));
    when(uploads.findOwned("alice", session.prepared().id())).thenReturn(Optional.of(session));
    assertError(ErrorCode.OPERATION_CONFLICT, () -> service.get("alice", session.prepared().id()));
    verify(direct, never()).sign(any(), any());
  }

  @Test
  void completedSessionRemainsReadableAndConfirmableAfterExpiryWithoutNewCapability() {
    DirectUpload session =
        new DirectUpload(OPERATION, asset(), DirectUploadStatus.COMPLETED, now.minusSeconds(100));
    when(uploads.findOwned("alice", session.prepared().id())).thenReturn(Optional.of(session));
    AssetUploadTicket result = service.get("alice", session.prepared().id());
    assertThat(result.status()).isEqualTo("completed");
    assertThat(result.method()).isNull();
    assertThat(result.url()).isNull();
    assertThat(result.headers()).isEmpty();
    assertThat(service.complete("alice", session.prepared().id()).id())
        .isEqualTo(session.prepared().id());
    verifyNoInteractions(storage);
    verify(direct, never()).sign(any(), any());
    verify(direct, never()).inspect(anyString());
  }

  @Test
  void expiredDeletingAndForeignSessionsCannotReachObjectStorage() {
    for (DirectUpload session :
        new DirectUpload[] {
          pending(now),
          new DirectUpload(OPERATION, asset(), DirectUploadStatus.DELETING, now.plusSeconds(600))
        }) {
      when(uploads.findOwned("alice", session.prepared().id())).thenReturn(Optional.of(session));
      assertError(
          ErrorCode.OPERATION_CONFLICT, () -> service.complete("alice", session.prepared().id()));
      assertError(
          ErrorCode.OPERATION_CONFLICT, () -> service.get("alice", session.prepared().id()));
    }
    when(uploads.findOwned("bob", "missing")).thenReturn(Optional.empty());
    assertError(ErrorCode.NOT_FOUND, () -> service.complete("bob", "missing"));
    verifyNoInteractions(storage);
    verify(direct, never()).inspect(anyString());
  }

  @Test
  void confirmsOnlyAfterHeadAndActualDigestMatchThenPublishesAtomically() {
    DirectUpload session = ready();
    when(uploads.complete("alice", session.prepared().id(), now))
        .thenReturn(
            new DirectUpload(
                OPERATION, session.prepared(), DirectUploadStatus.COMPLETED, session.expiresAt()));
    assertThat(service.complete("alice", session.prepared().id()).sha256()).isEqualTo(DIGEST);
    InOrder order = inOrder(direct, storage, uploads);
    order.verify(uploads).findOwned("alice", session.prepared().id());
    order.verify(direct).inspect(session.prepared().objectKey());
    order.verify(storage).read(session.prepared().objectKey(), 3L);
    order.verify(uploads).complete("alice", session.prepared().id(), now);
  }

  @Test
  void missingOrMismatchingObjectNeverPublishesMetadata() {
    DirectUpload session = ready();
    String key = session.prepared().objectKey();
    for (Optional<UploadedObject> head :
        List.of(
            Optional.<UploadedObject>empty(),
            Optional.of(new UploadedObject(4, "text/plain")),
            Optional.of(new UploadedObject(3, "image/png")))) {
      when(direct.inspect(key)).thenReturn(head);
      assertError(
          ErrorCode.OPERATION_CONFLICT, () -> service.complete("alice", session.prepared().id()));
    }
    when(direct.inspect(key)).thenReturn(Optional.of(new UploadedObject(3, "text/plain")));
    when(storage.read(key, 3)).thenReturn(new byte[] {1, 2, 3});
    assertError(
        ErrorCode.OPERATION_CONFLICT, () -> service.complete("alice", session.prepared().id()));
    when(storage.read(key, 3)).thenReturn(new byte[] {97, 98});
    assertError(
        ErrorCode.OPERATION_CONFLICT, () -> service.complete("alice", session.prepared().id()));
    verify(uploads, never()).complete(anyString(), anyString(), any());
    verify(storage, never()).discardNew(anyString());
  }

  @Test
  void boundedReadIntegrityFailureIsAConfirmationConflictWhileDependencyFailureIsRetained() {
    DirectUpload session = ready();
    when(storage.read(session.prepared().objectKey(), 3))
        .thenThrow(new BusinessException(ErrorCode.INTERNAL_ERROR));
    assertError(
        ErrorCode.OPERATION_CONFLICT, () -> service.complete("alice", session.prepared().id()));
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(storage)
        .read(session.prepared().objectKey(), 3);
    assertError(
        ErrorCode.DEPENDENCY_UNAVAILABLE, () -> service.complete("alice", session.prepared().id()));
    verify(uploads, never()).complete(anyString(), anyString(), any());
  }

  @Test
  void ninthConcurrentVerificationIsRejectedAndCompletedSessionsDoNotConsumePermits()
      throws Exception {
    DirectUpload session = ready();
    DirectUpload completed =
        new DirectUpload(
            OPERATION, session.prepared(), DirectUploadStatus.COMPLETED, session.expiresAt());
    when(uploads.complete("alice", session.prepared().id(), now)).thenReturn(completed);
    Asset alreadyPublished = asset();
    when(uploads.findOwned("alice", alreadyPublished.id()))
        .thenReturn(
            Optional.of(
                new DirectUpload(
                    OPERATION,
                    alreadyPublished,
                    DirectUploadStatus.COMPLETED,
                    now.minusSeconds(1))));
    CountDownLatch entered = new CountDownLatch(8);
    CountDownLatch release = new CountDownLatch(1);
    AtomicInteger active = new AtomicInteger();
    AtomicInteger maximum = new AtomicInteger();
    when(storage.read(session.prepared().objectKey(), 3))
        .thenAnswer(
            call -> {
              int concurrent = active.incrementAndGet();
              maximum.accumulateAndGet(concurrent, Math::max);
              entered.countDown();
              try {
                if (concurrent <= 8) {
                  assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
                }
                return CONTENT.clone();
              } finally {
                active.decrementAndGet();
              }
            });
    try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
      List<Future<AssetView>> running = new ArrayList<>();
      try {
        for (int index = 0; index < 8; index++) {
          running.add(executor.submit(() -> service.complete("alice", session.prepared().id())));
        }
        assertThat(entered.await(10, TimeUnit.SECONDS)).isTrue();
        assertThat(service.complete("alice", alreadyPublished.id()).id())
            .isEqualTo(alreadyPublished.id());
        assertError(
            ErrorCode.RATE_LIMITED, () -> service.complete("alice", session.prepared().id()));
        verify(storage, times(8)).read(session.prepared().objectKey(), 3);
      } finally {
        release.countDown();
      }
      for (Future<AssetView> result : running) {
        assertThat(result.get(10, TimeUnit.SECONDS).id()).isEqualTo(session.prepared().id());
      }
      assertThat(service.complete("alice", session.prepared().id()).id())
          .isEqualTo(session.prepared().id());
      assertThat(maximum.get()).isEqualTo(8);
      verify(storage, times(9)).read(session.prepared().objectKey(), 3);
    }
  }

  @Test
  void failedVerificationAlwaysReleasesItsPermitForTheNextAttempt() {
    DirectUpload session = ready();
    when(direct.inspect(session.prepared().objectKey()))
        .thenThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
    for (int attempt = 0; attempt < 9; attempt++) {
      assertError(
          ErrorCode.DEPENDENCY_UNAVAILABLE,
          () -> service.complete("alice", session.prepared().id()));
    }
    doReturn(Optional.of(new UploadedObject(3, "text/plain")))
        .when(direct)
        .inspect(session.prepared().objectKey());
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(storage)
        .read(session.prepared().objectKey(), 3);
    for (int attempt = 0; attempt < 9; attempt++) {
      assertError(
          ErrorCode.DEPENDENCY_UNAVAILABLE,
          () -> service.complete("alice", session.prepared().id()));
    }
    verify(uploads, never()).complete(anyString(), anyString(), any());
  }

  @Test
  void unknownCommitResultResolvesThroughPersistedCompletedSession() {
    DirectUpload session = ready();
    DirectUpload completed =
        new DirectUpload(
            OPERATION, session.prepared(), DirectUploadStatus.COMPLETED, session.expiresAt());
    when(uploads.findOwned("alice", session.prepared().id()))
        .thenReturn(Optional.of(session), Optional.of(completed));
    when(uploads.complete("alice", session.prepared().id(), now))
        .thenThrow(new IllegalStateException("commit acknowledgement lost"));
    assertThat(service.complete("alice", session.prepared().id()).id())
        .isEqualTo(session.prepared().id());
    verify(storage, never()).discardNew(anyString());
  }

  @Test
  void uncommittedFailureRemainsRetryableAndNeverDeletesUnknownBytes() {
    DirectUpload session = ready();
    IllegalStateException failure = new IllegalStateException("database unavailable");
    when(uploads.complete("alice", session.prepared().id(), now)).thenThrow(failure);
    assertThatThrownBy(() -> service.complete("alice", session.prepared().id())).isSameAs(failure);
    verify(storage, never()).discardNew(anyString());
  }

  @Test
  void ticketAndBuilderRedactCapabilityWhileJsonCanReturnRequiredHeaders() {
    AssetUploadTicket ticket = service.prepare("alice", input());
    assertThat(ticket.toString()).doesNotContain("signature", "secret", "If-None-Match");
    assertThat(AssetUploadTicket.builder().url(ticket.url()).headers(ticket.headers()).toString())
        .doesNotContain("signature", "secret", "If-None-Match");
    assertThat(ticket.headers()).containsEntry("If-None-Match", "*");
  }

  private DirectUpload ready() {
    DirectUpload session = pending(now.plusSeconds(600));
    when(uploads.findOwned("alice", session.prepared().id())).thenReturn(Optional.of(session));
    when(direct.inspect(session.prepared().objectKey()))
        .thenReturn(Optional.of(new UploadedObject(3, "text/plain")));
    when(storage.read(session.prepared().objectKey(), 3)).thenReturn(CONTENT.clone());
    return session;
  }

  private DirectUpload pending(Instant expiresAt) {
    return new DirectUpload(OPERATION, asset(), DirectUploadStatus.PENDING, expiresAt);
  }

  private Asset asset() {
    return Asset.create("alice", "file.txt", "text/plain", CONTENT, now);
  }

  private AssetUploadInput input() {
    return new AssetUploadInput(OPERATION, "file.txt", "text/plain", 3L, DIGEST);
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
