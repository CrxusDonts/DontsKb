package com.donts.backend.blog.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.application.render.BlogRenderer;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Operation;
import com.donts.backend.blog.domain.repository.PublishingRepository.Page;
import com.donts.backend.blog.domain.repository.PublishingRepository.Published;
import com.donts.backend.blog.domain.repository.PublishingRepository.TagCount;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PublishingService {
  /**
   * 发布域事务存储入口，所有写操作先串行化本账号。
   */
  private final PublishingRepository store;

  /**
   * 原文一致快照的公开边界，不接触知识模块持久化。
   */
  private final KnowledgeApi knowledge;

  /**
   * 可选附件公开边界，普通无资源发布不要求启用对象存储。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 安全DOM投影，权威内容保持独立JSON快照。
   */
  private final BlogRenderer renderer;

  /**
   * 预览有效期与版本时刻的可信时钟。
   */
  private final Clock clock;

  private static String mediaPrefix(String key, String version) {
    return "/api/v1/public/blog/" + key + "/media/" + version + "/";
  }

  private static String hash(String... values) {
    try {
      HexFormat hex = HexFormat.of();
      MessageDigest hasher = MessageDigest.getInstance("SHA-256");
      String json = JsonUtils.toJson(List.of(values));
      byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
      byte[] digest = hasher.digest(bytes);
      return hex.formatHex(digest);
    } catch (NoSuchAlgorithmException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }

  @Transactional(readOnly = true)
  public SiteRecord site(String owner) {
    return store.site(owner).orElse(null);
  }

  @Transactional
  public SiteRecord saveSite(String owner, long baseRevision, SiteConfig draft) {
    store.lockOwner(owner);
    SiteRecord previous = store.site(owner).orElse(null);
    if ((previous == null ? 0 : previous.revision()) != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (previous != null && !previous.draft().siteKey().equals(draft.siteKey())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    SiteRecord changed =
        new SiteRecord(
            previous == null ? UUID.randomUUID().toString() : previous.id(),
            owner,
            baseRevision + 1,
            draft,
            previous == null ? null : previous.currentVersionId());
    store.saveSite(changed);
    return changed;
  }

  @Transactional(readOnly = true)
  public SourceView source(String owner, String sourceId) {
    DocumentSnapshot source = knowledge.readSnapshot(owner, sourceId);
    PostRecord post = store.postForSource(owner, sourceId).orElse(null);
    Long publishedRevision =
        post != null && post.currentVersionId() != null
            ? store
                .version(owner, post.currentVersionId())
                .map(version -> version.source().revision())
                .orElse(null)
            : null;
    return new SourceView(post, source.revision(), source.title(), publishedRevision);
  }

  @Transactional
  public PostRecord saveDraft(
      String owner, String sourceId, long baseRevision, PostMetadata metadata) {
    store.lockOwner(owner);
    SiteRecord site = requiredSite(owner);
    knowledge.readSnapshot(owner, sourceId);
    PostRecord previous = store.postForSource(owner, sourceId).orElse(null);
    if ((previous == null ? 0 : previous.revision()) != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (previous != null
        && previous.fixedSlug() != null
        && !previous.fixedSlug().equals(metadata.slug())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PostRecord post =
        new PostRecord(
            previous == null ? UUID.randomUUID().toString() : previous.id(),
            owner,
            site.id(),
            sourceId,
            baseRevision + 1,
            metadata,
            previous == null ? null : previous.currentVersionId(),
            previous == null ? null : previous.fixedSlug(),
            previous == null ? null : previous.publishedAt());
    store.savePost(post);
    return post;
  }

  @Transactional(readOnly = true)
  public PageResult<PostRecord> posts(
      String owner, String q, String status, String tag, int page, int size) {
    PublishingRules.page(page, size);
    PublishingRules.text(q, 100, true);
    if (!Set.of(
            "",
            "unpublished",
            PublicationReceipt.STATUS_PUBLISHED,
            PublicationReceipt.STATUS_WITHDRAWN)
        .contains(status)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!tag.isEmpty()) {
      PublishingRules.slug(tag);
    }
    Page<PostRecord> result = store.managementPosts(owner, q, status, tag, page, size);
    return new PageResult<>(result.items(), result.total(), page, size);
  }

  @Transactional
  public PublicationSnapshot preparePost(
      String owner, String postId, long baseRevision, long sourceRevision) {
    store.lockOwner(owner);
    SiteRecord site = requiredSite(owner);
    PostRecord post = requiredPost(owner, postId);
    if (post.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    DocumentSnapshot source = knowledge.readSnapshot(owner, post.sourceDocumentId());
    if (source.revision() != sourceRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    String id = UUID.randomUUID().toString();
    List<MediaBinding> media =
        manifest(
            owner,
            source.content(),
            post.metadata().coverAssetId(),
            post.metadata().downloadAssetIds(),
            false);
    List<String> targets = renderer.internalTargets(source.content());
    DocumentContent content = source.content();
    String prefix = mediaPrefix(site.draft().siteKey(), id);
    List<PostRecord> publishedTargets = store.publishedTargets(owner, targets);
    ContentProjection projection =
        renderer.render(content, prefix, media, publishedTargets, site.draft().siteKey());
    PublicationSnapshot.PublicationSnapshotBuilder builder =
        PublicationSnapshot.builder()
            .id(id)
            .ownerId(owner)
            .siteId(site.id())
            .postId(post.id())
            .kind(PublicationSnapshot.KIND_POST)
            .baseRevision(baseRevision)
            .siteRevision(site.revision())
            .source(source)
            .metadata(post.metadata())
            .site(null)
            .projection(projection)
            .resources(media);
    long version = store.nextVersion(owner, post.id());
    Instant expiresAt = clock.instant().plus(Duration.ofMinutes(10));
    PublicationSnapshot preview = builder.version(version).expiresAt(expiresAt).build();
    store.savePreview(preview);
    return preview;
  }

  @Transactional
  public PublicationSnapshot prepareSite(String owner, long baseRevision) {
    store.lockOwner(owner);
    SiteRecord site = requiredSite(owner);
    if (site.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    String id = UUID.randomUUID().toString();
    List<MediaBinding> media =
        manifest(owner, site.draft().about(), site.draft().avatarAssetId(), List.of(), true);
    DocumentContent content = site.draft().about();
    String prefix = mediaPrefix(site.draft().siteKey(), id);
    List<String> targets = renderer.internalTargets(site.draft().about());
    List<PostRecord> publishedTargets = store.publishedTargets(owner, targets);
    ContentProjection projection =
        renderer.render(content, prefix, media, publishedTargets, site.draft().siteKey());
    PublicationSnapshot.PublicationSnapshotBuilder builder =
        PublicationSnapshot.builder()
            .id(id)
            .ownerId(owner)
            .siteId(site.id())
            .postId(null)
            .kind(PublicationSnapshot.KIND_SITE)
            .baseRevision(baseRevision)
            .siteRevision(site.revision())
            .source(null)
            .metadata(null)
            .site(site.draft())
            .projection(projection)
            .resources(media);
    long version = store.nextVersion(owner, site.id());
    Instant expiresAt = clock.instant().plus(Duration.ofMinutes(10));
    PublicationSnapshot preview = builder.version(version).expiresAt(expiresAt).build();
    store.savePreview(preview);
    return preview;
  }

  @Transactional(readOnly = true)
  public PublicationSnapshot preview(String owner, String id) {
    return requiredPreview(owner, id);
  }

  /**
   * 在调用方既定事务中加载归属正确且尚未过期的预览，不改变读写事务边界。
   */
  private PublicationSnapshot requiredPreview(String owner, String id) {
    PublicationSnapshot preview =
        store.preview(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!preview.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return preview;
  }

  @Transactional
  public PublicationReceipt publish(String owner, String previewId, String operationId) {
    PublishingRules.uuid(operationId);
    store.lockOwner(owner);
    String hash = hash("publish", previewId);
    Optional<Operation> previous = store.operation(owner, operationId);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    PublicationSnapshot preview = requiredPreview(owner, previewId);
    SiteRecord site = requiredSite(owner);
    PostRecord post = null;
    if (site.revision() != preview.siteRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (preview.kind().equals(PublicationSnapshot.KIND_POST)) {
      post = requiredPost(owner, preview.postId());
      if (post.revision() != preview.baseRevision()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      DocumentSnapshot source = knowledge.readSnapshot(owner, post.sourceDocumentId());
      if (source.revision() != preview.source().revision()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
    } else if (site.revision() != preview.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    validateManifest(owner, preview.resources());
    if (!store.consumePreview(owner, previewId)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    Instant now = clock.instant();
    store.saveVersion(preview, now);
    PublicationReceipt receipt;
    if (post != null) {
      PostRecord changed =
          new PostRecord(
              post.id(),
              owner,
              post.siteId(),
              post.sourceDocumentId(),
              post.revision() + 1,
              post.metadata(),
              preview.id(),
              preview.metadata().slug(),
              post.publishedAt() == null ? now : post.publishedAt());
      store.savePost(changed);
      receipt =
          new PublicationReceipt(
              post.id(),
              changed.revision(),
              preview.id(),
              preview.version(),
              PublicationReceipt.STATUS_PUBLISHED,
              "/blog/" + site.draft().siteKey() + "/" + changed.fixedSlug(),
              now);
    } else {
      SiteRecord changed =
          new SiteRecord(site.id(), owner, site.revision() + 1, site.draft(), preview.id());
      store.saveSite(changed);
      receipt =
          new PublicationReceipt(
              site.id(),
              changed.revision(),
              preview.id(),
              preview.version(),
              PublicationReceipt.STATUS_PUBLISHED,
              "/blog/" + site.draft().siteKey(),
              now);
    }
    store.saveOperation(owner, operationId, hash, receipt);
    return receipt;
  }

  @Transactional
  public PublicationReceipt withdraw(
      String owner, String postId, long baseRevision, String operationId) {
    PublishingRules.uuid(operationId);
    store.lockOwner(owner);
    String hash = hash("withdraw", postId, Long.toString(baseRevision));
    Optional<Operation> previous = store.operation(owner, operationId);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    PostRecord post = requiredPost(owner, postId);
    if (post.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PublicationSnapshot version =
        post.currentVersionId() == null
            ? null
            : store.version(owner, post.currentVersionId()).orElse(null);
    PostRecord changed =
        new PostRecord(
            post.id(),
            owner,
            post.siteId(),
            post.sourceDocumentId(),
            post.revision() + 1,
            post.metadata(),
            null,
            post.fixedSlug(),
            post.publishedAt());
    store.savePost(changed);
    PublicationReceipt receipt =
        new PublicationReceipt(
            post.id(),
            changed.revision(),
            version == null ? null : version.id(),
            version == null ? 0 : version.version(),
            PublicationReceipt.STATUS_WITHDRAWN,
            null,
            null);
    store.saveOperation(owner, operationId, hash, receipt);
    return receipt;
  }

  @Transactional
  public PublicationReceipt withdrawSite(String owner, long baseRevision, String operationId) {
    PublishingRules.uuid(operationId);
    store.lockOwner(owner);
    SiteRecord site = requiredSite(owner);
    String hash = hash("site-withdraw", site.id(), Long.toString(baseRevision));
    Optional<Operation> previous = store.operation(owner, operationId);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    if (site.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PublicationSnapshot version =
        site.currentVersionId() == null
            ? null
            : store.version(owner, site.currentVersionId()).orElse(null);
    SiteRecord changed = new SiteRecord(site.id(), owner, site.revision() + 1, site.draft(), null);
    store.saveSite(changed);
    PublicationReceipt receipt =
        new PublicationReceipt(
            site.id(),
            changed.revision(),
            version == null ? null : version.id(),
            version == null ? 0 : version.version(),
            PublicationReceipt.STATUS_WITHDRAWN,
            null,
            null);
    store.saveOperation(owner, operationId, hash, receipt);
    return receipt;
  }

  @Transactional(readOnly = true)
  public PublicBlogSite publicSite(String key) {
    SiteRecord site = publicSiteRecord(key);
    PublicationSnapshot version =
        store
            .publicVersion(key, site.currentVersionId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
            .snapshot();
    SiteConfig config = version.site();
    String avatar = resourceUrl(key, version, config.avatarAssetId());
    return PublicBlogSite.builder()
        .siteKey(key)
        .name(config.name())
        .tagline(config.tagline())
        .role(config.role())
        .introduction(config.introduction())
        .aboutHtml(version.projection().html())
        .avatar(avatar)
        .links(config.links())
        .version(version.version())
        .build();
  }

  @Transactional(readOnly = true)
  public PageResult<PublicBlogPostSummary> publicPosts(
      String key, String q, String tag, boolean chronological, int page, int size) {
    publicSiteRecord(key);
    PublishingRules.page(page, size);
    PublishingRules.text(q, 100, true);
    if (!tag.isEmpty()) {
      PublishingRules.slug(tag);
    }
    Page<Published> result = store.publicPosts(key, q, tag, chronological, page, size);
    List<PublicBlogPostSummary> posts =
        result.items().stream().map(value -> summary(key, value)).toList();
    return new PageResult<>(posts, result.total(), page, size);
  }

  @Transactional(readOnly = true)
  public PublicBlogPost publicPost(String key, String slug) {
    PublishingRules.slug(slug);
    Published published =
        store.publicPost(key, slug).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    PublicationSnapshot version = published.snapshot();
    List<PublicBlogDownload> downloads = new ArrayList<>();
    for (String id : version.metadata().downloadAssetIds()) {
      for (MediaBinding binding : version.resources()) {
        if (binding.assetId().equals(id) && binding.key() != null) {
          downloads.add(
              new PublicBlogDownload(
                  binding.filename(),
                  binding.mimeType(),
                  binding.size(),
                  mediaPrefix(key, version.id()) + binding.key()));
        }
      }
    }
    PublicBlogPostSummary summary = summary(key, published);
    return new PublicBlogPost(
        summary,
        version.projection().html(),
        version.projection().headings(),
        List.copyOf(downloads),
        version.version());
  }

  @Transactional(readOnly = true)
  public PageResult<TagCount> publicTags(String key, int page, int size) {
    publicSiteRecord(key);
    PublishingRules.page(page, size);
    Page<TagCount> result = store.publicTags(key, page, size);
    return new PageResult<>(result.items(), result.total(), page, size);
  }

  public PublicMedia publicMedia(String key, String versionId, String publicKey) {
    Published published =
        store
            .publicVersion(key, versionId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return readMedia(published.snapshot(), publicKey);
  }

  public PublicMedia previewMedia(String owner, String previewId, String key) {
    PublicationSnapshot preview = requiredPreview(owner, previewId);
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

  private List<MediaBinding> manifest(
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

  /**
   * 将已验证归属的附件元数据转换为显式公开权限；图片展示和附件下载独立授权。
   */
  private MediaBinding mediaBinding(
      AssetView asset, boolean image, String cover, List<String> downloads, boolean avatar) {
    if (image && !PublishingRules.IMAGE_TYPES.contains(asset.contentType())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean downloadable = downloads.contains(asset.id());
    String role;
    if (asset.id().equals(cover)) {
      role = avatar ? MediaBinding.ROLE_AVATAR : MediaBinding.ROLE_COVER;
    } else if (image) {
      role = MediaBinding.ROLE_IMAGE;
    } else {
      role = downloadable ? MediaBinding.ROLE_DOWNLOAD : MediaBinding.ROLE_RETAINED;
    }
    String publicKey = image || downloadable ? UUID.randomUUID().toString() : null;
    return new MediaBinding(
        publicKey,
        asset.id(),
        asset.fileName(),
        asset.contentType(),
        asset.size(),
        !image && downloadable,
        downloadable,
        role);
  }

  private void validateManifest(String owner, List<MediaBinding> resources) {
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

  private SiteRecord requiredSite(String owner) {
    return store.site(owner).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private PostRecord requiredPost(String owner, String id) {
    return store.post(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private SiteRecord publicSiteRecord(String key) {
    PublishingRules.slug(key);
    SiteRecord site =
        store.siteByKey(key).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (site.currentVersionId() == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return site;
  }

  private PublicBlogPostSummary summary(String key, Published published) {
    PublicationSnapshot version = published.snapshot();
    PostMetadata metadata = version.metadata();
    return PublicBlogPostSummary.builder()
        .id(version.postId())
        .slug(metadata.slug())
        .title(metadata.title())
        .summary(metadata.summary())
        .tags(metadata.tags())
        .pinned(metadata.pinned())
        .cover(resourceUrl(key, version, metadata.coverAssetId()))
        .publishedAt(published.firstPublishedAt())
        .updatedAt(published.publishedAt())
        .readingMinutes(
            Math.max(
                1,
                (version.projection().text().codePointCount(0, version.projection().text().length())
                        + 499)
                    / 500))
        .build();
  }

  private String resourceUrl(String key, PublicationSnapshot version, String assetId) {
    if (assetId == null) {
      return null;
    }
    return version.resources().stream()
        .filter(resource -> resource.assetId().equals(assetId) && resource.key() != null)
        .map(resource -> mediaPrefix(key, version.id()) + resource.key())
        .findFirst()
        .orElse(null);
  }
}
