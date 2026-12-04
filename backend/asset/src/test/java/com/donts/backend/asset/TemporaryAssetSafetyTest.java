package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.application.*;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class TemporaryAssetSafetyTest {
  @Test
  void oneFailedExpirationCannotStarveAnotherOwnedObject() {
    var repo = mock(EphemeralObjects.class);
    var requests = mock(AssetUploadRequests.class);
    var storage = mock(ObjectStorage.class);
    var owner = UUID.randomUUID().toString();
    List<EphemeralObject> rows = new ArrayList<>();
    for (int i = 0; i < 2; i++) {
      var place =
          new TaskFilePlacement(
              UUID.randomUUID().toString(),
              UUID.randomUUID().toString(),
              TaskFileArea.RUNS,
              UUID.randomUUID().toString(),
              "output.log");
      var asset =
          Asset.preparePlaced(
              owner, "output.log", "text/plain", new byte[] {1}, Instant.EPOCH, place);
      var row =
          EphemeralObject.builder()
              .asset(asset)
              .operationId(UUID.randomUUID().toString())
              .state(TemporaryAssetState.STORED)
              .expiresAt(Instant.EPOCH)
              .build();
      rows.add(row);
      when(repo.find(owner, asset.id())).thenReturn(Optional.of(row));
    }
    when(repo.expiredDue(any(), eq(32))).thenReturn(rows);
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(storage)
        .discardNew(rows.getFirst().asset().objectKey());
    when(storage.exists(rows.getFirst().asset().objectKey())).thenReturn(true);
    var temporary =
        new TemporaryAssets(
            repo,
            requests,
            storage,
            Clock.systemUTC(),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    assertThatCode(temporary::expireDue).doesNotThrowAnyException();
    verify(repo).expired(eq(owner), eq(rows.getLast().asset().id()), anyString(), any());
  }

  @Test
  void aVerifiedChecksumMismatchCannotMasqueradeAsDependencyUnavailability() {
    var storage = mock(ObjectStorage.class);
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(storage)
        .putNew(any(), any(), any());
    when(storage.read(any(), anyLong())).thenReturn(new byte[] {9, 9});
    AssetUploadRequests requests = (owner, operation, asset) -> asset;
    var placement =
        new ArtifactFilePlacement(
            UUID.randomUUID().toString(), 1, ArtifactFileArea.SOURCE, "main.py");
    var uploads =
        new IdempotentAssetUploads(
            mock(AssetRepository.class), storage, requests, Clock.systemUTC());
    assertThatThrownBy(
            () ->
                uploads.uploadOnce(
                    UUID.randomUUID().toString(),
                    UUID.randomUUID().toString(),
                    placement,
                    "main.py",
                    "text/plain",
                    new byte[] {1, 2}))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INTERNAL_ERROR));
    var temporary =
        new TemporaryAssets(
            mock(EphemeralObjects.class),
            requests,
            storage,
            Clock.systemUTC(),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    var place =
        new TaskFilePlacement(
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            TaskFileArea.RUNS,
            UUID.randomUUID().toString(),
            "output.log");
    assertThatThrownBy(
            () ->
                temporary.putTemporary(
                    UUID.randomUUID().toString(),
                    UUID.randomUUID().toString(),
                    place,
                    "output.log",
                    "text/plain",
                    new byte[] {1, 2}))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INTERNAL_ERROR));
  }

  @Test
  void rangeReadChecksOwnerExpiryAndUsesBoundedStorage() throws Exception {
    var repo = mock(EphemeralObjects.class);
    var storage = mock(ObjectStorage.class);
    var owner = UUID.randomUUID().toString();
    var place =
        new TaskFilePlacement(
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            TaskFileArea.RUNS,
            UUID.randomUUID().toString(),
            "result.txt");
    var asset =
        Asset.preparePlaced(owner, "result.txt", "text/plain", new byte[100], Instant.EPOCH, place);
    var row =
        EphemeralObject.builder()
            .asset(asset)
            .operationId(UUID.randomUUID().toString())
            .state(TemporaryAssetState.STORED)
            .expiresAt(Instant.now().plusSeconds(100))
            .build();
    when(repo.find(owner, asset.id())).thenReturn(Optional.of(row));
    var service =
        new TemporaryAssets(
            repo,
            mock(AssetUploadRequests.class),
            storage,
            Clock.systemUTC(),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    var range =
        TemporaryAssets.class.getMethod(
            "readTemporaryRange", String.class, String.class, long.class, int.class);
    var storageRange =
        ObjectStorage.class.getMethod("readRange", String.class, long.class, int.class, long.class);
    when(storageRange.invoke(storage, asset.objectKey(), 7L, 10, 100L)).thenReturn(new byte[10]);
    assertThat((byte[]) range.invoke(service, owner, asset.id(), 7L, 10)).hasSize(10);
    assertThatThrownBy(() -> range.invoke(service, "other", asset.id(), 7L, 10))
        .hasCauseInstanceOf(BusinessException.class);
    verify(storage, never()).read(anyString(), anyLong());
  }
}
