package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.PresignedDownload;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.api.TemporaryAssetView;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.asset.application.AssetService;
import com.donts.backend.asset.application.TemporaryAssets;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.EphemeralObject;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.asset.domain.repository.EphemeralObjects;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class PresignedReadFlowTest {
  /**
   * 固定时间点，便于断言预签名下载过期时间。
   */
  private final Instant now = Instant.parse("2026-11-22T12:00:00Z");

  /**
   * 固定时钟。
   */
  private final Clock clock = Clock.fixed(now, ZoneOffset.UTC);

  @Test
  void presignedDownloadRedactsUrlInToStringAndValidatesRequiredFields() {
    URI secretUrl =
        URI.create(
            "https://r2.example.test/private-bucket/objects/123?X-Amz-Credential=AKIATEST&X-Amz-Signature=super-secret-sig");
    PresignedDownload download =
        new PresignedDownload(secretUrl, 42L, "a".repeat(64), now.plusSeconds(60));

    assertThat(download.url()).isEqualTo(secretUrl);
    assertThat(download.toString())
        .isEqualTo(
            "PresignedDownload[size=42, sha256="
                + "a".repeat(64)
                + ", expiresAt="
                + now.plusSeconds(60)
                + ", url=REDACTED]")
        .doesNotContain("r2.example.test", "private-bucket", "AKIATEST", "super-secret-sig");

    assertThatThrownBy(() -> new PresignedDownload(null, 42L, "a".repeat(64), now))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new PresignedDownload(secretUrl, -1L, "a".repeat(64), now))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageNotContaining("super-secret-sig");
    assertThatThrownBy(() -> new PresignedDownload(secretUrl, 42L, null, now))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageNotContaining("super-secret-sig");
    assertThatThrownBy(() -> new PresignedDownload(secretUrl, 42L, "   ", now))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageNotContaining("super-secret-sig");
    assertThatThrownBy(() -> new PresignedDownload(secretUrl, 42L, "a".repeat(64), null))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageNotContaining("super-secret-sig");
  }

  @Test
  void apiDefaultPresignMethodsReturnEmptyWhenUnimplemented() {
    AssetApi defaultAssetApi =
        new AssetApi() {
          @Override
          public AssetView upload(String ownerId, String fileName, String mediaType, byte[] bytes) {
            return null;
          }

          @Override
          public AssetView get(String ownerId, String assetId) {
            return null;
          }

          @Override
          public List<AssetView> listOwned(String ownerId, List<String> assetIds) {
            return List.of();
          }

          @Override
          public Map<String, AssetView> requireOwned(String ownerId, List<String> assetIds) {
            throw new UnsupportedOperationException();
          }

          @Override
          public AssetDownload read(String ownerId, String assetId) {
            return null;
          }
        };
    AssetMaintenanceApi defaultMaintenanceApi =
        new AssetMaintenanceApi() {
          @Override
          public void expireDue() {}

          @Override
          public Set<String> filterStoredTemporaryIds(
              String owner, Collection<String> temporaryIds) {
            return Set.of();
          }

          @Override
          public Optional<TemporaryAssetView> recoverTemporary(String owner, String operationId) {
            return Optional.empty();
          }

          @Override
          public TemporaryAssetView putTemporary(
              String owner,
              String operationId,
              TaskFilePlacement placement,
              String fileName,
              String mediaType,
              byte[] bytes) {
            return null;
          }

          @Override
          public AssetApi.AssetDownload readTemporary(String owner, String temporaryId) {
            return null;
          }

          @Override
          public byte[] readTemporaryRange(
              String owner, String temporaryId, long offset, int length) {
            return new byte[0];
          }

          @Override
          public void expireTemporary(String owner, String operationId, String temporaryId) {}
        };

    assertThat(defaultAssetApi.presignRead("alice", "asset-1", Duration.ofSeconds(60))).isEmpty();
    assertThat(
            defaultMaintenanceApi.presignTemporaryRead("alice", "temp-1", Duration.ofSeconds(60)))
        .isEmpty();
  }

  @Test
  void assetServicePresignReadValidatesOwnershipAndValidityAndReturnsRedactedDownload() {
    AssetRepository repository = mock(AssetRepository.class);
    ObjectStorage objectStorage = mock(ObjectStorage.class);
    PresignedReadStorage presignedReadStorage = mock(PresignedReadStorage.class);
    AssetService service =
        new AssetService(
            repository,
            objectStorage,
            clock,
            provider(PresignedReadStorage.class, presignedReadStorage));

    byte[] content = "hello-r2".getBytes();
    Asset owned = Asset.create("alice", "input.txt", "text/plain", content, now.minusSeconds(10));
    when(repository.findOwned("alice", owned.id())).thenReturn(Optional.of(owned));
    when(repository.findOwned("bob", owned.id())).thenReturn(Optional.empty());
    URI expectedUri = URI.create("https://r2.example.test/bucket/" + owned.objectKey() + "?sig=1");
    when(presignedReadStorage.presignGet(owned.objectKey(), Duration.ofSeconds(60)))
        .thenReturn(expectedUri);

    Optional<PresignedDownload> result =
        service.presignRead("alice", owned.id(), Duration.ofSeconds(60));
    assertThat(result).isPresent();
    assertThat(result.get().url()).isEqualTo(expectedUri);
    assertThat(result.get().size()).isEqualTo(owned.size());
    assertThat(result.get().sha256()).isEqualTo(owned.sha256());
    assertThat(result.get().expiresAt()).isEqualTo(now.plusSeconds(60));
    verifyNoInteractions(objectStorage);

    when(presignedReadStorage.presignGet(owned.objectKey(), Duration.ofSeconds(1)))
        .thenReturn(expectedUri);
    when(presignedReadStorage.presignGet(owned.objectKey(), Duration.ofSeconds(120)))
        .thenReturn(expectedUri);
    assertThat(service.presignRead("alice", owned.id(), Duration.ofSeconds(1))).isPresent();
    assertThat(service.presignRead("alice", owned.id(), Duration.ofSeconds(120))).isPresent();
    verify(presignedReadStorage).presignGet(owned.objectKey(), Duration.ofSeconds(60));
    verify(presignedReadStorage).presignGet(owned.objectKey(), Duration.ofSeconds(1));
    verify(presignedReadStorage).presignGet(owned.objectKey(), Duration.ofSeconds(120));
    clearInvocations(presignedReadStorage, repository);

    assertThatThrownBy(() -> service.presignRead("bob", owned.id(), Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(repository).findOwned("bob", owned.id());
    clearInvocations(repository);

    for (Duration invalid :
        new Duration[] {
          null,
          Duration.ZERO,
          Duration.ofMillis(999),
          Duration.ofSeconds(121),
          Duration.ofSeconds(120, 1)
        }) {
      assertThatThrownBy(() -> service.presignRead("alice", owned.id(), invalid))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }

    verifyNoInteractions(repository);
    verifyNoMoreInteractions(presignedReadStorage);
  }

  @Test
  void assetServicePresignReadReturnsEmptyWhenPresignedStorageIsUnavailable() {
    AssetRepository repository = mock(AssetRepository.class);
    ObjectStorage objectStorage = mock(ObjectStorage.class);
    Asset owned = Asset.create("alice", "input.txt", "text/plain", new byte[] {1, 2}, now);
    when(repository.findOwned("alice", owned.id())).thenReturn(Optional.of(owned));

    AssetService legacyConstructorService = new AssetService(repository, objectStorage, clock);
    AssetService emptyProviderService =
        new AssetService(
            repository, objectStorage, clock, emptyProvider(PresignedReadStorage.class));

    assertThat(legacyConstructorService.presignRead("alice", owned.id(), Duration.ofSeconds(60)))
        .isEmpty();
    assertThat(emptyProviderService.presignRead("alice", owned.id(), Duration.ofSeconds(60)))
        .isEmpty();

    assertThatThrownBy(
            () -> legacyConstructorService.presignRead("alice", "missing", Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    assertThatThrownBy(
            () ->
                legacyConstructorService.presignRead("alice", owned.id(), Duration.ofSeconds(121)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  @Test
  void temporaryAssetsPresignTemporaryReadChecksOwnershipStateExpiryAndValidity() {
    EphemeralObjects objects = mock(EphemeralObjects.class);
    AssetUploadRequests requests = mock(AssetUploadRequests.class);
    ObjectStorage objectStorage = mock(ObjectStorage.class);
    PresignedReadStorage presignedReadStorage = mock(PresignedReadStorage.class);
    TemporaryAssets temporaryAssets =
        new TemporaryAssets(
            objects,
            requests,
            objectStorage,
            clock,
            provider(PresignedReadStorage.class, presignedReadStorage));

    String owner = UUID.randomUUID().toString();
    Asset storedAsset = placedAsset(owner, "snapshot.tar");
    EphemeralObject active =
        EphemeralObject.builder()
            .asset(storedAsset)
            .operationId(UUID.randomUUID().toString())
            .state(TemporaryAssetState.STORED)
            .expiresAt(now.plusSeconds(300))
            .build();
    when(objects.find(owner, storedAsset.id())).thenReturn(Optional.of(active));
    URI expectedUri =
        URI.create("https://r2.example.test/bucket/" + storedAsset.objectKey() + "?sig=temp");
    when(presignedReadStorage.presignGet(storedAsset.objectKey(), Duration.ofSeconds(60)))
        .thenReturn(expectedUri);

    Optional<PresignedDownload> result =
        temporaryAssets.presignTemporaryRead(owner, storedAsset.id(), Duration.ofSeconds(60));
    assertThat(result).isPresent();
    assertThat(result.get().url()).isEqualTo(expectedUri);
    assertThat(result.get().size()).isEqualTo(storedAsset.size());
    assertThat(result.get().sha256()).isEqualTo(storedAsset.sha256());
    assertThat(result.get().expiresAt()).isEqualTo(now.plusSeconds(60));
    verify(presignedReadStorage).presignGet(storedAsset.objectKey(), Duration.ofSeconds(60));
    verifyNoInteractions(objectStorage);

    when(presignedReadStorage.presignGet(storedAsset.objectKey(), Duration.ofSeconds(1)))
        .thenReturn(expectedUri);
    when(presignedReadStorage.presignGet(storedAsset.objectKey(), Duration.ofSeconds(120)))
        .thenReturn(expectedUri);
    assertThat(temporaryAssets.presignTemporaryRead(owner, storedAsset.id(), Duration.ofSeconds(1)))
        .isPresent();
    assertThat(
            temporaryAssets.presignTemporaryRead(owner, storedAsset.id(), Duration.ofSeconds(120)))
        .isPresent();
    verify(presignedReadStorage).presignGet(storedAsset.objectKey(), Duration.ofSeconds(1));
    verify(presignedReadStorage).presignGet(storedAsset.objectKey(), Duration.ofSeconds(120));
    clearInvocations(presignedReadStorage);

    // 到期时间等于或早于当前时钟时，拒绝签发并统一返回 NOT_FOUND。
    EphemeralObject expiredByTime = active.toBuilder().expiresAt(now).build();
    when(objects.find(owner, "expired-time")).thenReturn(Optional.of(expiredByTime));
    assertThatThrownBy(
            () ->
                temporaryAssets.presignTemporaryRead(owner, "expired-time", Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

    // 状态已标记为 EXPIRED 时，即使期限未到也拒绝签发。
    EphemeralObject expiredByState =
        active.expired(UUID.randomUUID().toString(), now.minusSeconds(1));
    when(objects.find(owner, "expired-state")).thenReturn(Optional.of(expiredByState));
    assertThatThrownBy(
            () ->
                temporaryAssets.presignTemporaryRead(
                    owner, "expired-state", Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

    // 非归属者不可签发。
    when(objects.find("other-owner", storedAsset.id())).thenReturn(Optional.empty());
    assertThatThrownBy(
            () ->
                temporaryAssets.presignTemporaryRead(
                    "other-owner", storedAsset.id(), Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    clearInvocations(objects);

    // 非法有效期在查库前直接拒绝。
    for (Duration invalid :
        new Duration[] {null, Duration.ZERO, Duration.ofMillis(999), Duration.ofSeconds(121)}) {
      assertThatThrownBy(
              () -> temporaryAssets.presignTemporaryRead(owner, storedAsset.id(), invalid))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }

    verifyNoInteractions(objects);
    verifyNoMoreInteractions(presignedReadStorage);
  }

  @Test
  void temporaryAssetsPresignTemporaryReadReturnsEmptyWhenPresignedStorageIsUnavailable() {
    EphemeralObjects objects = mock(EphemeralObjects.class);
    AssetUploadRequests requests = mock(AssetUploadRequests.class);
    ObjectStorage objectStorage = mock(ObjectStorage.class);
    String owner = UUID.randomUUID().toString();
    Asset storedAsset = placedAsset(owner, "snapshot.tar");
    EphemeralObject active =
        EphemeralObject.builder()
            .asset(storedAsset)
            .operationId(UUID.randomUUID().toString())
            .state(TemporaryAssetState.STORED)
            .expiresAt(now.plusSeconds(300))
            .build();
    when(objects.find(owner, storedAsset.id())).thenReturn(Optional.of(active));

    TemporaryAssets legacyConstructor =
        new TemporaryAssets(objects, requests, objectStorage, clock);
    TemporaryAssets emptyProvider =
        new TemporaryAssets(
            objects, requests, objectStorage, clock, emptyProvider(PresignedReadStorage.class));

    assertThat(
            legacyConstructor.presignTemporaryRead(owner, storedAsset.id(), Duration.ofSeconds(60)))
        .isEmpty();
    assertThat(emptyProvider.presignTemporaryRead(owner, storedAsset.id(), Duration.ofSeconds(60)))
        .isEmpty();

    assertThatThrownBy(
            () -> legacyConstructor.presignTemporaryRead(owner, "missing", Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    assertThatThrownBy(
            () -> legacyConstructor.presignTemporaryRead(owner, storedAsset.id(), Duration.ZERO))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  private static Asset placedAsset(String owner, String fileName) {
    TaskFilePlacement placement =
        new TaskFilePlacement(
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            TaskFileArea.SNAPSHOTS,
            UUID.randomUUID().toString(),
            fileName);
    return Asset.preparePlaced(
        owner, fileName, "application/x-tar", new byte[] {1, 2, 3}, Instant.EPOCH, placement);
  }

  private static <T> ObjectProvider<T> provider(Class<T> type, T value) {
    StaticListableBeanFactory factory = new StaticListableBeanFactory();
    factory.addBean("test-bean", value);
    return factory.getBeanProvider(type);
  }

  private static <T> ObjectProvider<T> emptyProvider(Class<T> type) {
    return new StaticListableBeanFactory().getBeanProvider(type);
  }
}
