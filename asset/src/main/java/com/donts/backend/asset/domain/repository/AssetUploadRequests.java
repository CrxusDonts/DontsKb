package com.donts.backend.asset.domain.repository;

import com.donts.backend.asset.api.placement.AssetPlacement;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.EphemeralObject;
import com.donts.backend.asset.domain.model.ManagedUploadState;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AssetUploadRequests {
  default Asset reservePlaced(
      String owner, String operationId, Asset candidate, AssetPlacement placement) {
    return reserve(owner, operationId, candidate);
  }

  default void settle(String owner, String operationId, ManagedUploadState state) {}

  default void defer(String owner, String operationId, Instant retryAt) {}

  /** 到期且尚未进入临时账本的本功能上传；不扫描普通附件或正式作品。 */
  default List<EphemeralObject> expiredUnpublishedTemporary(Instant now, int limit) {
    return List.of();
  }

  default Optional<Asset> find(String owner, String operationId) {
    return Optional.empty();
  }

  Asset reserve(String owner, String operationId, Asset candidate);
}
