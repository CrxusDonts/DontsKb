package com.donts.backend.asset.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Slf4j
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class AssetService implements AssetApi {
  /**
   * 私有附件元数据及可信归属查询边界。
   */
  private final AssetRepository assets;

  /**
   * 不可变原始字节存储，不接收客户端桶或对象键。
   */
  private final ObjectStorage storage;

  /**
   * 元数据创建时刻使用的可控时钟。
   */
  private final Clock clock;

  /**
   * 可选注入的短时只读预签名存储边界；未启用预签名存储时回退为空。
   */
  private final ObjectProvider<PresignedReadStorage> presignedReads;

  @Autowired
  public AssetService(
      AssetRepository assets,
      ObjectStorage storage,
      Clock clock,
      ObjectProvider<PresignedReadStorage> presignedReads) {
    this.assets = assets;
    this.storage = storage;
    this.clock = clock;
    this.presignedReads = presignedReads;
  }

  public AssetService(AssetRepository assets, ObjectStorage storage, Clock clock) {
    this(assets, storage, clock, null);
  }

  @Override
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public AssetView upload(String ownerId, String fileName, String mediaType, byte[] bytes) {
    // 1. 校验并复制有限字节，确保后续摘要与对象写入不受调用方修改影响。
    if (bytes == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (bytes.length > Asset.MAX_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    byte[] immutableBytes = bytes.clone();
    Asset created = Asset.create(ownerId, fileName, mediaType, immutableBytes, clock.instant());

    // 2. 远程 PUT 不占用数据库事务；仅新键写入确认后才发布元数据。
    storage.putNew(created.objectKey(), created.contentType(), immutableBytes);
    try {
      assets.insert(created);
    } catch (RuntimeException original) {
      // 3. 先排除数据库提交结果不明但元数据已存在的情况，不能补偿已发布的对象。
      try {
        if (assets.findOwned(ownerId, created.id()).isEmpty()) {
          storage.discardNew(created.objectKey());
        }
      } catch (RuntimeException cleanup) {
        original.addSuppressed(cleanup);
        log.warn("附件元数据写入失败且补偿未完成，附件标识：{}", created.id());
      }
      throw original;
    }
    return AssetViews.from(created);
  }

  @Override
  public AssetView get(String ownerId, String assetId) {
    Asset owned =
        assets
            .findOwned(ownerId, assetId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return AssetViews.from(owned);
  }

  @Override
  public AssetDownload read(String ownerId, String assetId) {
    // 先校验元数据归属，其他账号与不存在的附件都不能触达对象存储。
    Asset owned =
        assets
            .findOwned(ownerId, assetId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    byte[] bytes = storage.read(owned.objectKey(), owned.size());
    if (bytes == null
        || bytes.length != owned.size()
        || !Asset.sha256(bytes).equals(owned.sha256())) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    return new AssetDownload(AssetViews.from(owned), bytes);
  }

  @Override
  public Optional<PresignedDownload> presignRead(
      String ownerId, String assetId, Duration validity) {
    // 1. 校验短时预签名有效窗口，在查询元数据前拒绝非法时长。
    PresignedReadStorage.requireValidity(validity);

    // 2. 先核实可信归属元数据，未归属或不存在附件不得触达签名器。
    Asset owned =
        assets
            .findOwned(ownerId, assetId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));

    // 3. 预签名存储不可用时回退为空，否则仅对服务端对象键签发短时只读地址。
    PresignedReadStorage signer = presignedReads == null ? null : presignedReads.getIfAvailable();
    if (signer == null) {
      return Optional.empty();
    }
    Instant expiresAt = clock.instant().plus(validity);
    URI url = signer.presignGet(owned.objectKey(), validity);
    return Optional.of(new PresignedDownload(url, owned.size(), owned.sha256(), expiresAt));
  }

  @Override
  public List<AssetView> listOwned(String ownerId, List<String> assetIds) {
    return List.copyOf(ownedMetadata(ownerId, assetIds, false).values());
  }

  @Override
  public Map<String, AssetView> requireOwned(String ownerId, List<String> assetIds) {
    return ownedMetadata(ownerId, assetIds, true);
  }

  private Map<String, AssetView> ownedMetadata(
      String ownerId, List<String> assetIds, boolean requireAll) {
    // 输入本身有界且只接受标识，元数据通过一次归属 SQL 获取，不访问原始对象。
    if (ownerId == null
        || ownerId.isBlank()
        || assetIds == null
        || assetIds.size() > 100
        || assetIds.stream().anyMatch(id -> id == null || id.isBlank() || id.length() > 36)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<String> distinct = new ArrayList<>(new LinkedHashSet<>(assetIds));
    if (distinct.isEmpty()) {
      return Map.of();
    }
    Map<String, Asset> owned = new LinkedHashMap<>();
    for (Asset asset : assets.listOwned(ownerId, distinct)) {
      owned.put(asset.id(), asset);
    }
    Map<String, AssetView> ordered = new LinkedHashMap<>();
    for (String id : distinct) {
      Asset asset = owned.get(id);
      if (asset != null) {
        ordered.put(id, AssetViews.from(asset));
      } else if (requireAll) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    return Collections.unmodifiableMap(ordered);
  }

  @Override
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public void discardUnreferenced(String ownerId, String assetId) {
    if (ownerId == null || ownerId.isBlank() || assetId == null || assetId.isBlank()) {
      return;
    }
    Optional<Asset> target = assets.findOwned(ownerId, assetId);
    if (target.isEmpty()) {
      return;
    }
    if (assets.deleteOwnedIfUnreferenced(ownerId, assetId)) {
      try {
        storage.discardNew(target.get().objectKey());
      } catch (RuntimeException cleanupFailed) {
        log.warn("孤儿附件对象补偿删除未完成，附件标识={}，异常={}", assetId, cleanupFailed.getClass().getSimpleName());
      }
    }
  }
}
