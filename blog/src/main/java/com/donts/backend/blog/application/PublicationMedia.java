package com.donts.backend.blog.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Published;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class PublicationMedia {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  /** 可选附件访问边界。 */
  private final ObjectProvider<AssetApi> assets;

  /** 在调用方事务中校验发布对象的归属和状态。 */
  private final PublishingAccess access;

  public static String mediaPrefix(String key, String version) {
    return PublishingRules.PUBLIC_BLOG_API_PREFIX + key + "/media/" + version + "/";
  }

  public PublicMedia publicMedia(String key, String versionId, String publicKey) {
    Published published =
        store
            .publicVersion(key, versionId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return readMedia(published.snapshot(), publicKey);
  }

  public PublicMedia previewMedia(String owner, String previewId, String key) {
    PublicationSnapshot preview = access.requiredPreview(owner, previewId);
    return readMedia(preview, key);
  }

  private PublicMedia readMedia(PublicationSnapshot snapshot, String publicKey) {
    MediaBinding binding =
        snapshot.resources().stream()
            .filter(resource -> resource.key() != null && resource.key().equals(publicKey))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    AssetDownload download = assetApi().read(snapshot.ownerId(), binding.assetId());
    if (!binding.filename().equals(download.metadata().fileName())
        || !binding.mimeType().equals(download.metadata().contentType())
        || binding.size() != download.metadata().size()) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    return new PublicMedia(binding, download.bytes());
  }

  public List<MediaBinding> manifest(
      String owner, DocumentContent content, String cover, List<String> downloads, boolean avatar) {
    LinkedHashMap<String, Boolean> requested = new LinkedHashMap<>();
    content
        .assetReferences()
        .forEach(reference -> requested.put(reference.assetId(), reference.image()));
    if (cover != null) {
      requested.put(cover, true);
    }
    for (String id : downloads) {
      requested.putIfAbsent(id, false);
    }
    if (requested.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (requested.isEmpty()) {
      return List.of();
    }
    Map<String, AssetView> metadata = ownedMetadata(owner, List.copyOf(requested.keySet()));
    List<MediaBinding> bindings = new ArrayList<>();
    for (Map.Entry<String, Boolean> entry : requested.entrySet()) {
      bindings.add(
          mediaBinding(metadata.get(entry.getKey()), entry.getValue(), cover, downloads, avatar));
    }
    return List.copyOf(bindings);
  }

  private MediaBinding mediaBinding(
      AssetView asset, boolean image, String cover, List<String> downloads, boolean avatar) {
    if (image && !EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(asset.contentType())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean downloadable = downloads.contains(asset.id());
    MediaRole role;
    if (asset.id().equals(cover)) {
      role = avatar ? MediaRole.AVATAR : MediaRole.COVER;
    } else if (image) {
      role = MediaRole.IMAGE;
    } else {
      role = downloadable ? MediaRole.DOWNLOAD : MediaRole.RETAINED;
    }
    String publicKey = image || downloadable ? UUID.randomUUID().toString() : null;
    return MediaBinding.of(
        publicKey,
        asset.id(),
        asset.fileName(),
        asset.contentType(),
        asset.size(),
        !image && downloadable,
        downloadable,
        role);
  }

  public void validateManifest(String owner, List<MediaBinding> resources) {
    if (resources.isEmpty()) {
      return;
    }
    Map<String, AssetView> owned =
        ownedMetadata(owner, resources.stream().map(MediaBinding::assetId).toList());
    for (MediaBinding resource : resources) {
      AssetView asset = owned.get(resource.assetId());
      if (!asset.fileName().equals(resource.filename())
          || !asset.contentType().equals(resource.mimeType())
          || asset.size() != resource.size()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
    }
  }

  private Map<String, AssetView> ownedMetadata(String owner, List<String> ids) {
    List<AssetView> result = assetApi().listOwned(owner, ids);
    Map<String, AssetView> byId = new HashMap<>();
    for (AssetView asset : result) {
      byId.put(asset.id(), asset);
    }
    if (byId.size() != ids.size()
        || result.size() != ids.size()
        || !byId.keySet().containsAll(ids)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return byId;
  }

  private AssetApi assetApi() {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return api;
  }
}
