package com.donts.backend.asset;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.application.upload.DirectUploadCleanup;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.model.DirectUploadStatus;
import com.donts.backend.asset.domain.repository.DirectUploads;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

class DirectUploadCleanupTest {
  @Test
  void removesOnlyClaimedKeysAndRetainsFailedDeletionForLaterRetry() {
    Instant now = Instant.parse("2026-11-08T00:00:00Z");
    DirectUploads uploads = mock(DirectUploads.class);
    ObjectStorage storage = mock(ObjectStorage.class);
    Asset first = Asset.create("alice", "first", null, new byte[0], now.minusSeconds(7200));
    Asset second = Asset.create("bob", "second", null, new byte[0], now.minusSeconds(7200));
    when(uploads.claimExpired(now, 20))
        .thenReturn(
            List.of(
                new DirectUpload(
                    "operation-1", first, DirectUploadStatus.DELETING, now.minusSeconds(6600)),
                new DirectUpload(
                    "operation-2", second, DirectUploadStatus.DELETING, now.minusSeconds(6600))));
    doThrow(new IllegalStateException("temporary storage failure"))
        .when(storage)
        .discardNew(first.objectKey());
    DirectUploadCleanup cleanup =
        new DirectUploadCleanup(uploads, storage, Clock.fixed(now, ZoneOffset.UTC));

    cleanup.cleanExpired();

    verify(uploads).claimExpired(now, 20);
    verify(storage).discardNew(first.objectKey());
    verify(uploads, never()).removeDeleting(first.id());
    InOrder order = inOrder(storage, uploads);
    order.verify(storage).discardNew(second.objectKey());
    order.verify(uploads).removeDeleting(second.id());
    verify(storage, never()).read(anyString(), anyLong());
  }
}
