package com.donts.backend.agent.infrastructure.skill;

import com.donts.backend.agent.application.skill.SkillBundleArchive;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Duration;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** 基于 {@link AssetApi} 的私有技能 ZIP bundle 存储适配器，附带进程内有界 LRU 字节缓存。 */
@Slf4j
@Component
public class AssetSkillBundleStore implements SkillBundleStore {
  /** 进程内缓存总字节上限：32 MiB。 */
  static final long DEFAULT_MAX_TOTAL_BYTES = 32L * 1024 * 1024;

  /** 进程内缓存最大条目数：64。 */
  static final int DEFAULT_MAX_ENTRIES = 64;

  /** 私有附件公开契约（可选注入，缺失时按依赖不可用拒绝读写）。 */
  private final ObjectProvider<AssetApi> assets;

  /** 缓存总字节上限。 */
  private final long maxTotalBytes;

  /** 缓存条目数上限。 */
  private final int maxEntries;

  /** LRU 缓存互斥锁。 */
  private final Object cacheLock = new Object();

  /** 按访问顺序维护的缓存映射：key = ownerId:assetId:expectedSha256。 */
  private final Map<String, byte[]> cache = new LinkedHashMap<>(16, 0.75f, true);

  /** 当前缓存累计字节数。 */
  private long cachedBytes;

  @Autowired
  public AssetSkillBundleStore(ObjectProvider<AssetApi> assets) {
    this(assets, DEFAULT_MAX_TOTAL_BYTES, DEFAULT_MAX_ENTRIES);
  }

  AssetSkillBundleStore(ObjectProvider<AssetApi> assets, long maxTotalBytes, int maxEntries) {
    this.assets = assets;
    this.maxTotalBytes = maxTotalBytes;
    this.maxEntries = maxEntries;
  }

  @Override
  public StoredBundle upload(String ownerId, byte[] zipBytes) {
    if (ownerId == null || ownerId.isBlank() || zipBytes == null || zipBytes.length == 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (zipBytes.length > SkillBundleArchive.MAX_BUNDLE_ZIP_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    byte[] payload = zipBytes.clone();
    String localSha256 = ContentDigests.sha256(payload);
    AssetApi.AssetView view =
        assetApi()
            .upload(
                ownerId,
                SkillBundleArchive.BUNDLE_FILE_NAME,
                SkillBundleArchive.BUNDLE_MEDIA_TYPE,
                payload);
    if (view == null
        || view.id() == null
        || view.id().isBlank()
        || view.size() <= 0
        || view.size() != payload.length
        || view.size() > SkillBundleArchive.MAX_BUNDLE_ZIP_BYTES
        || view.sha256() == null
        || !view.sha256().equalsIgnoreCase(localSha256)) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    String normalizedSha256 = view.sha256().toLowerCase(Locale.ROOT);
    putCached(cacheKey(ownerId, view.id(), normalizedSha256), payload);
    return new StoredBundle(view.id(), normalizedSha256, (int) view.size());
  }

  @Override
  public byte[] read(String ownerId, String assetId, String expectedSha256) {
    if (ownerId == null
        || ownerId.isBlank()
        || assetId == null
        || assetId.isBlank()
        || expectedSha256 == null
        || expectedSha256.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalizedSha256 = expectedSha256.toLowerCase(Locale.ROOT);
    String key = cacheKey(ownerId, assetId, normalizedSha256);
    byte[] cached = getCached(key);
    if (cached != null) {
      return cached;
    }
    AssetApi.AssetDownload download = assetApi().read(ownerId, assetId);
    byte[] bytes = download.bytes();
    if (!ContentDigests.sha256(bytes).equals(normalizedSha256)) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    if (download.metadata() != null
        && download.metadata().sha256() != null
        && !download.metadata().sha256().equalsIgnoreCase(normalizedSha256)) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    putCached(key, bytes);
    return bytes;
  }

  @Override
  public Optional<AssetApi.PresignedDownload> presignRead(
      String ownerId, String assetId, Duration validity) {
    if (ownerId == null || ownerId.isBlank() || assetId == null || assetId.isBlank()) {
      return Optional.empty();
    }
    AssetApi api = assets == null ? null : assets.getIfAvailable();
    if (api == null) {
      return Optional.empty();
    }
    return api.presignRead(ownerId, assetId, validity);
  }

  @Override
  public void discardUnreferenced(String ownerId, String assetId) {
    if (ownerId == null || ownerId.isBlank() || assetId == null || assetId.isBlank()) {
      return;
    }
    evictAsset(ownerId, assetId);
    AssetApi api = assets == null ? null : assets.getIfAvailable();
    if (api == null) {
      return;
    }
    try {
      api.discardUnreferenced(ownerId, assetId);
    } catch (RuntimeException failed) {
      log.warn(
          "Failed to discard unreferenced skill bundle: ownerId={}, assetId={}, cause={}",
          ownerId,
          assetId,
          failed.getClass().getSimpleName());
    }
  }

  private AssetApi assetApi() {
    AssetApi api = assets == null ? null : assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return api;
  }

  private static String cacheKey(String ownerId, String assetId, String expectedSha256) {
    return ownerId + ":" + assetId + ":" + expectedSha256;
  }

  private byte[] getCached(String key) {
    synchronized (cacheLock) {
      byte[] value = cache.get(key);
      return value == null ? null : value.clone();
    }
  }

  private void putCached(String key, byte[] bytes) {
    if (bytes == null || bytes.length > maxTotalBytes || maxEntries <= 0) {
      return;
    }
    byte[] copy = bytes.clone();
    synchronized (cacheLock) {
      byte[] previous = cache.remove(key);
      if (previous != null) {
        cachedBytes -= previous.length;
      }
      cache.put(key, copy);
      cachedBytes += copy.length;
      Iterator<Map.Entry<String, byte[]>> iterator = cache.entrySet().iterator();
      while ((cache.size() > maxEntries || cachedBytes > maxTotalBytes) && iterator.hasNext()) {
        Map.Entry<String, byte[]> eldest = iterator.next();
        cachedBytes -= eldest.getValue().length;
        iterator.remove();
      }
    }
  }

  private void evictAsset(String ownerId, String assetId) {
    String prefix = ownerId + ":" + assetId + ":";
    synchronized (cacheLock) {
      Iterator<Map.Entry<String, byte[]>> iterator = cache.entrySet().iterator();
      while (iterator.hasNext()) {
        Map.Entry<String, byte[]> entry = iterator.next();
        if (entry.getKey().startsWith(prefix)) {
          cachedBytes -= entry.getValue().length;
          iterator.remove();
        }
      }
    }
  }
}
