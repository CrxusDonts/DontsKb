package com.donts.backend.asset;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.application.TemporaryAssets;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class TemporaryAssetCleanupTest {
  @Test
  void onlyExpiredOwnedLedgerObjectsAreDeletedAndAuditIsRetained() {
    var repo = mock(EphemeralObjects.class);
    var storage = mock(ObjectStorage.class);
    var requests = mock(AssetUploadRequests.class);
    var asset =
        Asset.preparePlaced(
            UUID.randomUUID().toString(),
            "execution.json",
            "application/json",
            new byte[] {1},
            Instant.EPOCH,
            new com.donts.backend.asset.api.placement.TaskFilePlacement(
                UUID.randomUUID().toString(),
                UUID.randomUUID().toString(),
                com.donts.backend.asset.api.placement.TaskFileArea.RUNS,
                UUID.randomUUID().toString(),
                "execution.json"));
    var row =
        EphemeralObject.builder()
            .asset(asset)
            .operationId(UUID.randomUUID().toString())
            .state(TemporaryAssetState.STORED)
            .expiresAt(Instant.EPOCH.plusSeconds(604800))
            .build();
    when(repo.expiredDue(any(), eq(32))).thenReturn(List.of(row));
    when(repo.find(asset.ownerId(), asset.id())).thenReturn(Optional.of(row));
    var service = new TemporaryAssets(repo, requests, storage, Clock.systemUTC());
    service.expireDue();
    verify(storage).discardNew(asset.objectKey());
    verify(repo).expired(eq(asset.ownerId()), eq(asset.id()), anyString(), any());
    verify(requests).expiredUnpublishedTemporary(any(), eq(32));
    verifyNoMoreInteractions(requests);
  }
}
