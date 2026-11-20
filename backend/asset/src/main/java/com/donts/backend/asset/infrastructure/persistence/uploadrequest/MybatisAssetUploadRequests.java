package com.donts.backend.asset.infrastructure.persistence.uploadrequest;

import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.EphemeralObject;
import com.donts.backend.asset.domain.model.ManagedUploadState;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisAssetUploadRequests implements AssetUploadRequests {
  private final AssetUploadMapper mapper;

  @Override
  public List<EphemeralObject> expiredUnpublishedTemporary(Instant now, int limit) {
    return mapper.expiredUnpublishedTemporary(now, limit).stream()
        .map(
            row -> {
              Asset asset = JsonUtils.fromJson(row.assetJson(), Asset.class);
              return EphemeralObject.builder()
                  .asset(asset)
                  .operationId(row.operationId())
                  .state(TemporaryAssetState.STORED)
                  .expiresAt(asset.createdAt().plus(Duration.ofDays(7)))
                  .build();
            })
        .toList();
  }

  @Override
  public Optional<Asset> find(String owner, String operation) {
    return Optional.ofNullable(mapper.find(owner, operation))
        .map(s -> JsonUtils.fromJson(s, Asset.class));
  }

  @Override
  public Asset reserve(String owner, String operation, Asset candidate) {
    return reservePlaced(owner, operation, candidate, null);
  }

  @Override
  public Asset reservePlaced(
      String owner, String operation, Asset candidate, AssetPlacement placement) {
    String candidateJson = JsonUtils.toJson(candidate);
    String area =
        placement instanceof TaskFilePlacement task
                && task.area() != TaskFileArea.INPUTS
                && task.area() != TaskFileArea.OUTPUTS
            ? task.area().getCode()
            : null;
    AssetUploadRequestRow row =
        AssetUploadRequestRow.builder()
            .asset(candidate)
            .operationId(operation)
            .prepared(candidateJson)
            .managedKey(placement == null ? null : candidate.objectKey())
            .managedState(placement == null ? null : ManagedUploadState.PENDING.getCode())
            .temporaryArea(area)
            .temporaryDeadline(area == null ? null : candidate.createdAt().plus(Duration.ofDays(7)))
            .build();
    mapper.reserve(row);
    String persistedJson = mapper.find(owner, operation);
    if (persistedJson == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return JsonUtils.fromJson(persistedJson, Asset.class);
  }

  @Override
  public void settle(String owner, String operation, ManagedUploadState state) {
    mapper.settle(owner, operation, state.getCode());
  }

  @Override
  public void defer(String owner, String operation, Instant retryAt) {
    mapper.defer(owner, operation, retryAt);
  }
}
