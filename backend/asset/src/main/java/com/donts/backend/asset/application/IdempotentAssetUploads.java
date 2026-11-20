package com.donts.backend.asset.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.AssetObjectKeys;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class IdempotentAssetUploads implements AssetUploadApi {
  private final AssetRepository assets;
  private final ObjectStorage storage;
  private final AssetUploadRequests requests;
  private final Clock clock;

  @Override
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public AssetApi.AssetView uploadOnce(
      String owner, String operation, String fileName, String mediaType, byte[] input) {
    return upload(owner, operation, null, fileName, mediaType, input);
  }

  @Override
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public AssetApi.AssetView uploadOnce(
      String owner,
      String operation,
      AssetPlacement placement,
      String fileName,
      String mediaType,
      byte[] input) {
    if (placement == null
        || placement instanceof TaskFilePlacement task
            && task.area() != TaskFileArea.INPUTS
            && task.area() != TaskFileArea.OUTPUTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return upload(owner, operation, placement, fileName, mediaType, input);
  }

  private AssetApi.AssetView upload(
      String owner,
      String operation,
      AssetPlacement placement,
      String fileName,
      String mediaType,
      byte[] input) {
    try {
      UUID.fromString(operation);
    } catch (RuntimeException _) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (input == null) throw new BusinessException(ErrorCode.INVALID_INPUT);
    byte[] bytes = input.clone();
    Asset candidate =
        placement == null
            ? Asset.create(owner, fileName, mediaType, bytes, clock.instant())
            : Asset.preparePlaced(owner, fileName, mediaType, bytes, clock.instant(), placement);
    // 短事务先固定随机对象键，远程PUT没有持有数据库事务。
    Asset prepared =
        placement == null
            ? requests.reserve(owner, operation, candidate)
            : requests.reservePlaced(owner, operation, candidate, placement);
    if ((placement == null
            ? !prepared.objectKey().startsWith(AssetObjectKeys.RANDOM_OBJECT_KEY_PREFIX)
            : !prepared.objectKey().equals(candidate.objectKey()))
        || !prepared.sha256().equals(candidate.sha256())
        || prepared.size() != candidate.size()
        || !prepared.fileName().equals(candidate.fileName())
        || !prepared.contentType().equals(candidate.contentType()))
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    Optional<Asset> existing = assets.findOwned(owner, prepared.id());
    if (existing.isPresent()) return view(existing.get());
    VerifiedAssetWrites.put(storage, requests, prepared, operation, bytes);
    try {
      if (placement == null) {
        assets.insert(prepared);
      } else {
        assets.insertPlaced(prepared, placement);
      }
    } catch (RuntimeException insertFailure) {
      // 并发确认或提交响应未知时只核实原ID，永不删除或覆盖未知对象。
      if (assets.findOwned(owner, prepared.id()).isEmpty()) throw insertFailure;
    }
    return view(prepared);
  }

  private static AssetApi.AssetView view(Asset asset) {
    return AssetApi.AssetView.builder()
        .id(asset.id())
        .fileName(asset.fileName())
        .contentType(asset.contentType())
        .size(asset.size())
        .sha256(asset.sha256())
        .createdAt(asset.createdAt())
        .build();
  }
}
