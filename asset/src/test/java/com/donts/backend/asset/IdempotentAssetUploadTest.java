package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.application.IdempotentAssetUploads;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class IdempotentAssetUploadTest {
  @Test
  void recoversLostPutResponseAndReusesOnePreparedObjectWithoutOverwritingBytes() {
    Map<String, Asset> rows = new HashMap<>();
    var repository = mock(AssetRepository.class);
    when(repository.findOwned(anyString(), anyString()))
        .thenAnswer(call -> Optional.ofNullable(rows.get(call.getArgument(1))));
    doAnswer(
            call -> {
              Asset asset = call.getArgument(0);
              rows.put(asset.id(), asset);
              return null;
            })
        .when(repository)
        .insert(any());
    Map<String, Asset> journal = new HashMap<>();
    AssetUploadRequests requests =
        (owner, operation, candidate) ->
            journal.computeIfAbsent(owner + operation, key -> candidate);
    Map<String, byte[]> bytes = new HashMap<>();
    ObjectStorage storage =
        new ObjectStorage() {
          public void putNew(String key, String type, byte[] value) {
            bytes.putIfAbsent(key, value.clone());
            throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
          }

          public byte[] read(String key, long size) {
            return bytes.get(key).clone();
          }

          public void discardNew(String key) {
            throw new AssertionError("A prepared upload must never delete unknown bytes");
          }
        };
    var service =
        new IdempotentAssetUploads(repository, storage, requests, java.time.Clock.systemUTC());
    String operation = UUID.randomUUID().toString();
    var first =
        service.uploadOnce("owner", operation, "material.md", "text/markdown", new byte[] {1, 2});
    var retry =
        service.uploadOnce("owner", operation, "material.md", "text/markdown", new byte[] {1, 2});
    assertThat(retry.id()).isEqualTo(first.id());
    assertThat(bytes).hasSize(1);
    assertThat(rows).hasSize(1);
    assertThatThrownBy(
            () ->
                service.uploadOnce(
                    "owner", operation, "material.md", "text/markdown", new byte[] {3}))
        .isInstanceOf(BusinessException.class);
    assertThat(bytes.values().iterator().next()).containsExactly(1, 2);
  }
}
