package com.donts.backend.blog.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.application.render.BlogHtmlEmbed;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Published;
import com.donts.backend.blog.domain.share.DocumentShareRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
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
    return new PublicMedia(binding, readBinding(snapshot.ownerId(), binding));
  }

  private byte[] readBinding(String owner, MediaBinding binding) {
    AssetDownload download = assetApi().read(owner, binding.assetId());
    if (!binding.filename().equals(download.metadata().fileName())
        || !binding.mimeType().equals(download.metadata().contentType())
        || binding.size() != download.metadata().size()) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    return download.bytes();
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
    Map<String, AssetView> metadata =
        assetApi().requireOwned(owner, List.copyOf(requested.keySet()));
    List<MediaBinding> bindings = new ArrayList<>();
    for (Map.Entry<String, Boolean> entry : requested.entrySet()) {
      bindings.add(
          mediaBinding(metadata.get(entry.getKey()), entry.getValue(), cover, downloads, avatar));
    }
    return List.copyOf(bindings);
  }

  /** 只读取本次正文 HTML 块匹配且已校验归属的附件，复用重复出现的同一作品。 */
  public Map<String, BlogHtmlEmbed> inlineHtml(
      String owner, DocumentContent content, List<MediaBinding> resources) {
    Map<String, MediaBinding> manifest = new HashMap<>();
    for (MediaBinding binding : resources) {
      manifest.put(binding.assetId(), binding);
    }
    Map<String, MediaBinding> works = new LinkedHashMap<>();
    long total = 0;
    for (EditorAssetReference reference : content.nativeAssetReferences()) {
      if (reference.usage() != EditorAssetUsage.HTML_EMBED) {
        continue;
      }
      MediaBinding binding = manifest.get(reference.assetId());
      if (binding == null
          || !EditorMediaTypes.HTML_MIME_TYPE.equals(binding.mimeType())
          || !binding.filename().equals(reference.filename())
          || binding.size() != reference.size()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      total += binding.size();
      if (total > PublishingRules.MAX_EMBEDDED_PROJECTION_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      works.put(binding.assetId(), binding);
    }
    Map<String, BlogHtmlEmbed> documents = new HashMap<>();
    for (MediaBinding work : works.values()) {
      documents.put(work.assetId(), BlogHtmlEmbed.fromBytes(readBinding(owner, work)));
    }
    return Map.copyOf(documents);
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
        assetApi().requireOwned(owner, resources.stream().map(MediaBinding::assetId).toList());
    // 每份发布清单只能为一个附件登记一条授权。
    if (owned.size() != resources.size()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    for (MediaBinding resource : resources) {
      AssetView asset = owned.get(resource.assetId());
      if (!asset.fileName().equals(resource.filename())
          || !asset.contentType().equals(resource.mimeType())
          || asset.size() != resource.size()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
    }
  }

  /**
   * 为单篇私密分享派生确定性正文媒体白名单：仅放行正文引用的安全图片/图表预览，不开放普通附件匿名下载。
   */
  public List<MediaBinding> shareManifest(
      String owner, String shareId, String token, DocumentContent content) {
    LinkedHashMap<String, Boolean> requested = new LinkedHashMap<>();
    content
        .assetReferences()
        .forEach(
            reference ->
                requested.merge(
                    reference.assetId(), reference.image(), (existing, next) -> existing || next));
    if (requested.isEmpty()) {
      return List.of();
    }
    if (requested.size() > DocumentShareRules.MAX_SHARE_RESOURCES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    List<AssetView> owned = assetApi().listOwned(owner, List.copyOf(requested.keySet()));
    List<MediaBinding> bindings = new ArrayList<>(owned.size());
    for (AssetView asset : owned) {
      boolean isImage = Boolean.TRUE.equals(requested.get(asset.id()));
      boolean safeImage =
          isImage && EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(asset.contentType());
      String publicKey = safeImage ? DocumentShareRules.mediaKey(shareId, token, asset.id()) : null;
      MediaRole role = safeImage ? MediaRole.IMAGE : MediaRole.RETAINED;
      bindings.add(
          MediaBinding.of(
              publicKey,
              asset.id(),
              asset.fileName(),
              asset.contentType(),
              asset.size(),
              false,
              false,
              role));
    }
    return List.copyOf(bindings);
  }

  /** 按当前分享文档正文的确定性媒体白名单读取安全图片字节；未匹配或非图片统一返回 404。 */
  public PublicMedia readShareMedia(
      String owner, String shareId, String token, DocumentContent content, String mediaKey) {
    List<MediaBinding> bindings = shareManifest(owner, shareId, token, content);
    MediaBinding matched =
        bindings.stream()
            .filter(
                binding ->
                    binding.key() != null
                        && binding.key().equals(mediaKey)
                        && binding.roleEnum() == MediaRole.IMAGE
                        && binding.canDisplayImage())
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return new PublicMedia(matched, readBinding(owner, matched));
  }

  private AssetApi assetApi() {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return api;
  }
}
