package com.donts.backend.asset.application;

import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

/** 临时字节事务外写入/删除，短事务只保存原操作及审计。 */
@Service
@Slf4j
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
public class TemporaryAssets implements AssetMaintenanceApi {
  /** 独立临时元数据。 */
  private final EphemeralObjects objects;

  /** 在任何PUT前持久固定ID和对象键。 */
  private final AssetUploadRequests requests;

  /** 有界条件对象存储。 */
  private final ObjectStorage storage;

  /** 可信期限时钟。 */
  private final Clock clock;

  /** 可选注入的短时只读预签名存储边界；未启用预签名存储时回退为空。 */
  private final ObjectProvider<PresignedReadStorage> presignedReads;

  @Autowired
  public TemporaryAssets(
      EphemeralObjects objects,
      AssetUploadRequests requests,
      ObjectStorage storage,
      Clock clock,
      ObjectProvider<PresignedReadStorage> presignedReads) {
    this.objects = objects;
    this.requests = requests;
    this.storage = storage;
    this.clock = clock;
    this.presignedReads = presignedReads;
  }

  public TemporaryAssets(
      EphemeralObjects objects, AssetUploadRequests requests, ObjectStorage storage, Clock clock) {
    this(objects, requests, storage, clock, null);
  }

  @Override
  public void expireDue() {
    for (EphemeralObject orphan : requests.expiredUnpublishedTemporary(clock.instant(), 32)) {
      try {
        recoverTemporary(orphan.asset().ownerId(), orphan.operationId());
      } catch (RuntimeException failure) {
        requests.defer(
            orphan.asset().ownerId(), orphan.operationId(), clock.instant().plusSeconds(30));
        log.warn("临时上传核实待重试 ({})", failure.getClass().getSimpleName());
      }
    }
    for (EphemeralObject row : objects.expiredDue(clock.instant(), 32)) {
      try {
        expireTemporary(row.asset().ownerId(), expiration(row.asset().id()), row.asset().id());
      } catch (RuntimeException failure) {
        objects.deferExpiration(
            row.asset().ownerId(), row.asset().id(), clock.instant().plusSeconds(30));
        log.warn("临时对象过期待重试 ({})", failure.getClass().getSimpleName());
      }
    }
  }

  @Override
  public Set<String> filterStoredTemporaryIds(String owner, Collection<String> temporaryIds) {
    if (owner == null || owner.isBlank() || temporaryIds == null || temporaryIds.isEmpty()) {
      return Set.of();
    }
    List<String> ids =
        temporaryIds.stream().filter(id -> id != null && !id.isBlank()).distinct().toList();
    if (ids.isEmpty()) {
      return Set.of();
    }
    return objects.filterStoredIds(owner, ids, clock.instant());
  }

  @Override
  public Optional<TemporaryAssetView> recoverTemporary(String owner, String operation) {
    operation(operation);
    return requests
        .find(owner, operation)
        .map(
            original -> {
              EphemeralObject existing = objects.find(owner, original.id()).orElse(null);
              if (existing != null) {
                return view(existing);
              }
              String key = original.objectKey();
              if (!AssetObjectKeys.isTemporaryTaskKey(owner, key)) {
                throw new BusinessException(ErrorCode.INVALID_INPUT);
              }
              Instant deadline = original.createdAt().plus(Duration.ofDays(7));
              boolean present = storage.exists(key);
              if (!present && deadline.isAfter(clock.instant())) {
                return null;
              }
              if (present) {
                byte[] bytes = storage.read(key, original.size());
                if (bytes.length != original.size()
                    || !Asset.sha256(bytes).equals(original.sha256())) {
                  requests.settle(owner, operation, ManagedUploadState.CONFLICT);
                  throw new BusinessException(ErrorCode.INTERNAL_ERROR);
                }
              }
              EphemeralObject recovered =
                  EphemeralObject.builder()
                      .asset(original)
                      .operationId(operation)
                      .state(present ? TemporaryAssetState.STORED : TemporaryAssetState.EXPIRED)
                      .expiresAt(deadline)
                      .expiredAt(present ? null : clock.instant())
                      .build();
              objects.publish(recovered);
              if (present && !deadline.isAfter(clock.instant())) {
                expireTemporary(owner, expiration(original.id()), original.id());
              }
              return view(objects.find(owner, original.id()).orElseThrow());
            });
  }

  @Override
  public TemporaryAssetView putTemporary(
      String owner,
      String operation,
      TaskFilePlacement placement,
      String fileName,
      String mediaType,
      byte[] input) {
    operation(operation);
    if (placement == null
        || placement.area() == TaskFileArea.INPUTS
        || placement.area() == TaskFileArea.OUTPUTS
        || input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    byte[] bytes = input.clone();
    Asset candidate =
        Asset.preparePlaced(owner, fileName, mediaType, bytes, clock.instant(), placement);
    Asset prepared = requests.reservePlaced(owner, operation, candidate, placement);
    if (!prepared.objectKey().equals(candidate.objectKey())
        || !prepared.sha256().equals(candidate.sha256())
        || !prepared.fileName().equals(candidate.fileName())
        || !prepared.contentType().equals(candidate.contentType())
        || prepared.size() != candidate.size()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    EphemeralObject existing = objects.find(owner, prepared.id()).orElse(null);
    if (existing != null) {
      if (existing.state() == TemporaryAssetState.STORED
          && !existing.expiresAt().isAfter(clock.instant())) {
        expireTemporary(owner, expiration(existing.asset().id()), existing.asset().id());
        return view(owned(owner, existing.asset().id()));
      }
      return view(existing);
    }
    if (!prepared.createdAt().plus(Duration.ofDays(7)).isAfter(clock.instant())) {
      return recoverTemporary(owner, operation)
          .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }
    VerifiedAssetWrites.put(storage, requests, prepared, operation, bytes);
    EphemeralObject stored =
        EphemeralObject.builder()
            .asset(prepared)
            .operationId(operation)
            .state(TemporaryAssetState.STORED)
            .expiresAt(prepared.createdAt().plus(Duration.ofDays(7)))
            .build();
    try {
      objects.publish(stored);
    } catch (RuntimeException unknown) {
      if (objects.find(owner, prepared.id()).isEmpty()) {
        throw unknown;
      }
    }
    return view(objects.find(owner, prepared.id()).orElse(stored));
  }

  @Override
  public AssetApi.AssetDownload readTemporary(String owner, String id) {
    EphemeralObject row = owned(owner, id);
    if (row.state() != TemporaryAssetState.STORED || !row.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Asset a = row.asset();
    byte[] bytes;
    try {
      bytes = storage.read(a.objectKey(), a.size());
    } catch (RuntimeException missing) {
      if (!storage.exists(a.objectKey())) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      throw missing;
    }
    if (bytes.length != a.size() || !Asset.sha256(bytes).equals(a.sha256())) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    AssetApi.AssetView metadata =
        AssetApi.AssetView.builder()
            .id(a.id())
            .fileName(a.fileName())
            .contentType(a.contentType())
            .size(a.size())
            .sha256(a.sha256())
            .createdAt(a.createdAt())
            .build();
    return new AssetApi.AssetDownload(metadata, bytes);
  }

  @Override
  public Optional<AssetApi.PresignedDownload> presignTemporaryRead(
      String ownerId, String temporaryId, Duration validity) {
    // 1. 校验短时预签名有效窗口，在查询元数据前拒绝非法时长。
    PresignedReadStorage.requireValidity(validity);

    // 2. 先核实可信归属、STORED 状态与未过期期限，无效或已过期临时对象不得签发读取地址。
    EphemeralObject row = owned(ownerId, temporaryId);
    if (row.state() != TemporaryAssetState.STORED || !row.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 3. 预签名存储不可用时回退为空，否则仅对服务端对象键签发短时只读地址。
    PresignedReadStorage signer = presignedReads == null ? null : presignedReads.getIfAvailable();
    if (signer == null) {
      return Optional.empty();
    }
    Asset asset = row.asset();
    Instant expiresAt = clock.instant().plus(validity);
    URI url = signer.presignGet(asset.objectKey(), validity);
    return Optional.of(
        new AssetApi.PresignedDownload(url, asset.size(), asset.sha256(), expiresAt));
  }

  @Override
  public byte[] readTemporaryRange(String owner, String id, long offset, int length) {
    EphemeralObject row = owned(owner, id);
    if (row.state() != TemporaryAssetState.STORED || !row.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Asset asset = row.asset();
    if (offset < 0 || length < 1 || length > 16384 || offset > asset.size() - length) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return storage.readRange(asset.objectKey(), offset, length, asset.size());
  }

  @Override
  public void expireTemporary(String owner, String operation, String id) {
    operation(operation);
    EphemeralObject row = owned(owner, id);
    objects.reserveExpiration(owner, operation, id);
    if (row.state() == TemporaryAssetState.EXPIRED) {
      return;
    }
    try {
      storage.discardNew(row.asset().objectKey());
    } catch (RuntimeException unknown) {
      if (storage.exists(row.asset().objectKey())) {
        throw unknown;
      }
    }
    objects.expired(owner, id, operation, clock.instant());
  }

  private EphemeralObject owned(String owner, String id) {
    return objects.find(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private static void operation(String operation) {
    try {
      UUID.fromString(operation);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String expiration(String id) {
    return UUID.nameUUIDFromBytes(("expire:" + id).getBytes(StandardCharsets.UTF_8)).toString();
  }

  private static TemporaryAssetView view(EphemeralObject row) {
    return new TemporaryAssetView(
        row.asset().id(),
        row.state().getCode(),
        row.asset().size(),
        row.asset().sha256(),
        row.expiresAt());
  }
}
