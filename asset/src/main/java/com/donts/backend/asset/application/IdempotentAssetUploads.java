package com.donts.backend.asset.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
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
    try {
      UUID.fromString(operation);
    } catch (RuntimeException _) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (input == null) throw new BusinessException(ErrorCode.INVALID_INPUT);
    byte[] bytes = input.clone();
    var candidate = Asset.create(owner, fileName, mediaType, bytes, clock.instant());
    // 短事务先固定随机对象键，远程PUT没有持有数据库事务。
    var prepared = requests.reserve(owner, operation, candidate);
    if (!prepared.sha256().equals(candidate.sha256())
        || prepared.size() != candidate.size()
        || !prepared.fileName().equals(candidate.fileName())
        || !prepared.contentType().equals(candidate.contentType()))
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    var existing = assets.findOwned(owner, prepared.id());
    if (existing.isPresent()) return view(existing.get());
    try {
      storage.putNew(prepared.objectKey(), prepared.contentType(), bytes);
    } catch (RuntimeException putFailure) {
      try {
        byte[] found = storage.read(prepared.objectKey(), prepared.size());
        if (!Asset.sha256(found).equals(prepared.sha256()))
          throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      } catch (RuntimeException verifyFailure) {
        putFailure.addSuppressed(verifyFailure);
        throw putFailure;
      }
    }
    try {
      assets.insert(prepared);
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
