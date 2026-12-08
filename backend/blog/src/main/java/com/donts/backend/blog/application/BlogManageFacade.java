package com.donts.backend.blog.application;

import com.donts.backend.blog.api.BlogManageApi;
import com.donts.backend.blog.application.dto.SourceView;
import com.donts.backend.blog.application.share.DocumentShareService;
import com.donts.backend.blog.application.share.dto.DocumentShareItem;
import com.donts.backend.blog.application.share.dto.DocumentShareView;
import com.donts.backend.blog.application.share.dto.ShareExpirationPolicy;
import com.donts.backend.blog.application.tag.PublishingTagService;
import com.donts.backend.blog.domain.model.PostMetadata;
import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.PublicationReceipt;
import com.donts.backend.blog.domain.model.PublicationSnapshot;
import com.donts.backend.blog.domain.model.PublicationStatus;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.blog.domain.model.SiteRecord;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.tag.model.ManagementTag;
import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 博客发布与文章私密分享跨模块公共契约实现；复用既有发布、标签与分享应用服务，并全程校验可信 owner 归属。
 */
@Service
@RequiredArgsConstructor
public class BlogManageFacade implements BlogManageApi {
  /** 标签名称复用匹配时的最大查询页大小。 */
  private static final int TAG_LOOKUP_PAGE_SIZE = 50;

  /** 纯非 ASCII 标签名派生稳定 slug 的前缀。 */
  private static final String DERIVED_TAG_PREFIX = "tag-";

  /** 标签 slug 最大长度。 */
  private static final int MAX_SLUG_LENGTH = 100;

  /** 站点管理服务。 */
  private final SiteService siteService;

  /** 发布草稿与来源查询服务。 */
  private final DraftService draftService;

  /** 发布预览快照准备服务。 */
  private final PreviewService previewService;

  /** 正式发布与撤回服务。 */
  private final PublicationService publicationService;

  /** 博客标签目录服务。 */
  private final PublishingTagService tagService;

  /** 单篇文章私密只读分享服务。 */
  private final DocumentShareService shareService;

  /** 博客归属文章查询仓储（用于按 documentId 或 postId 撤回，包括源文档已入回收站场景）。 */
  private final PublishingRepository store;

  /** 源文档公开只读元数据查询，用于补全单篇分享的标题与活动状态。 */
  private final KnowledgeApi knowledge;

  @Override
  @Transactional(readOnly = true)
  public PageResult<PostSummary> listPosts(
      String ownerId, String query, String status, String tag, int page, int pageSize) {
    String owner = requireOwner(ownerId);
    String normalizedQuery = normalizeFilter(query);
    String normalizedStatus = normalizeFilter(status);
    String normalizedTag = normalizeFilter(tag);
    PageResult<PostRecord> records =
        draftService.posts(owner, normalizedQuery, normalizedStatus, normalizedTag, page, pageSize);
    String siteKey = siteKeyOf(siteService.site(owner));
    List<PostSummary> summaries =
        records.items().stream().map(post -> toPostSummary(post, siteKey)).toList();
    return new PageResult<>(summaries, records.total(), records.page(), records.pageSize());
  }

  @Override
  @Transactional(readOnly = true)
  public PostDetail getPost(String ownerId, String documentId) {
    String owner = requireOwner(ownerId);
    String normalizedDocId = requireNonBlank(documentId);
    SourceView source = draftService.source(owner, normalizedDocId);
    SiteRecord site = siteService.site(owner);
    PostRecord post = source.post();
    PostSummary summary = post == null ? null : toPostSummary(post, siteKeyOf(site));
    List<String> downloads = post == null ? List.of() : post.metadata().downloadAssetIds();
    PostDetail detail =
        PostDetail.builder()
            .documentId(normalizedDocId)
            .sourceTitle(source.sourceTitle())
            .sourceRevision(source.sourceRevision())
            .publishedSourceRevision(source.publishedSourceRevision())
            .siteConfigured(site != null)
            .sitePublished(site != null && site.currentVersionId() != null)
            .post(summary)
            .downloadAssetIds(downloads)
            .build();
    return detail;
  }

  @Override
  @Transactional(readOnly = true)
  public PageResult<TagSummary> listTags(String ownerId, String query, int page, int pageSize) {
    String owner = requireOwner(ownerId);
    PageResult<ManagementTag> result =
        tagService.list(owner, normalizeFilter(query), page, pageSize);
    List<TagSummary> items =
        result.items().stream()
            .map(tag -> new TagSummary(tag.name(), tag.slug(), tag.names(), tag.count()))
            .toList();
    return new PageResult<>(items, result.total(), result.page(), result.pageSize());
  }

  @Override
  @Transactional(readOnly = true)
  public List<ShareSummary> listShares(String ownerId, String documentId) {
    String owner = requireOwner(ownerId);
    if (StringUtils.isBlank(documentId)) {
      return shareService.list(owner).stream().map(BlogManageFacade::toShareSummary).toList();
    }
    Optional<DocumentShareView> shareOpt = shareService.get(owner, documentId.trim());
    if (shareOpt.isEmpty()) {
      return List.of();
    }
    ShareSummary summary = toShareSummary(owner, shareOpt.get());
    return List.of(summary);
  }

  @Override
  @Transactional
  public PublishResult publish(String ownerId, PublishCommand command) {
    String owner = requireOwner(ownerId);
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String documentId = requireNonBlank(command.documentId());
    String operationId = resolveOperationId(command.operationId());
    SourceView source = draftService.source(owner, documentId);
    PostRecord existing = source.post();
    long currentRevision = existing == null ? 0L : existing.revision();
    if (command.baseRevision() != null && command.baseRevision() != currentRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PostMetadata merged =
        mergeMetadata(
            owner,
            existing,
            source.sourceTitle(),
            command.title(),
            command.slug(),
            command.summary(),
            command.tags(),
            command.pinned(),
            command.coverAssetId(),
            command.clearCover(),
            command.downloadAssetIds());
    PostRecord targetPost =
        existing == null || !merged.equals(existing.metadata())
            ? draftService.saveDraft(owner, documentId, currentRevision, merged)
            : existing;
    PublicationSnapshot preview =
        previewService.preparePost(
            owner, targetPost.id(), targetPost.revision(), source.sourceRevision());
    PublicationReceipt receipt = publicationService.publish(owner, preview.id(), operationId);
    PublishResult result =
        PublishResult.builder()
            .postId(targetPost.id())
            .documentId(documentId)
            .revision(receipt.revision())
            .versionId(receipt.versionId())
            .version(receipt.version())
            .status(receipt.status())
            .publicPath(receipt.url())
            .publishedAt(receipt.publishedAt())
            .slug(merged.slug())
            .title(merged.title())
            .build();
    return result;
  }

  @Override
  @Transactional
  public PublishResult unpublish(String ownerId, UnpublishCommand command) {
    String owner = requireOwner(ownerId);
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PostRecord post = resolveOwnedPost(owner, command.documentId(), command.postId());
    long baseRevision = command.baseRevision() == null ? post.revision() : command.baseRevision();
    String operationId = resolveOperationId(command.operationId());
    PublicationReceipt receipt =
        publicationService.withdraw(owner, post.id(), baseRevision, operationId);
    String slug = post.fixedSlug() != null ? post.fixedSlug() : post.metadata().slug();
    PublishResult result =
        PublishResult.builder()
            .postId(post.id())
            .documentId(post.sourceDocumentId())
            .revision(receipt.revision())
            .versionId(receipt.versionId())
            .version(receipt.version())
            .status(receipt.status())
            .publicPath(receipt.url())
            .publishedAt(receipt.publishedAt())
            .slug(slug)
            .title(post.metadata().title())
            .build();
    return result;
  }

  @Override
  @Transactional
  public PostSummary updateMeta(String ownerId, UpdateMetaCommand command) {
    String owner = requireOwner(ownerId);
    if (command == null || !hasMetadataChange(command)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String documentId = requireNonBlank(command.documentId());
    SourceView source = draftService.source(owner, documentId);
    PostRecord existing = source.post();
    long currentRevision = existing == null ? 0L : existing.revision();
    long baseRevision = command.baseRevision() == null ? currentRevision : command.baseRevision();
    PostMetadata merged =
        mergeMetadata(
            owner,
            existing,
            source.sourceTitle(),
            command.title(),
            command.slug(),
            command.summary(),
            command.tags(),
            command.pinned(),
            command.coverAssetId(),
            command.clearCover(),
            command.downloadAssetIds());
    PostRecord saved = draftService.saveDraft(owner, documentId, baseRevision, merged);
    String siteKey = siteKeyOf(siteService.site(owner));
    return toPostSummary(saved, siteKey);
  }

  @Override
  @Transactional
  public ShareSummary createShare(String ownerId, CreateShareCommand command) {
    String owner = requireOwner(ownerId);
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String documentId = requireNonBlank(command.documentId());
    Optional<DocumentShareView> existing = shareService.get(owner, documentId);
    long baseRevision =
        command.baseRevision() != null
            ? command.baseRevision()
            : existing.map(DocumentShareView::revision).orElse(0L);
    ShareExpirationPolicy policy =
        command.expiresAt() != null ? ShareExpirationPolicy.UNTIL : ShareExpirationPolicy.NEVER;
    DocumentShareView saved =
        shareService.upsert(owner, documentId, true, policy, command.expiresAt(), baseRevision);
    return toShareSummary(owner, saved);
  }

  @Override
  @Transactional
  public void revokeShare(String ownerId, String documentId) {
    String owner = requireOwner(ownerId);
    String normalizedDocId = requireNonBlank(documentId);
    shareService.delete(owner, normalizedDocId);
  }

  private PostRecord resolveOwnedPost(String owner, String documentId, String postId) {
    boolean hasPostId = StringUtils.isNotBlank(postId);
    boolean hasDocumentId = StringUtils.isNotBlank(documentId);
    if (!hasPostId && !hasDocumentId) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Optional<PostRecord> found =
        hasPostId
            ? store.post(owner, postId.trim())
            : store.postForSource(owner, documentId.trim());
    return found.orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private PostMetadata mergeMetadata(
      String owner,
      PostRecord existing,
      String sourceTitle,
      String requestedTitle,
      String requestedSlug,
      String requestedSummary,
      List<BlogTagView> requestedTags,
      Boolean requestedPinned,
      String requestedCoverAssetId,
      boolean clearCover,
      List<String> requestedDownloadAssetIds) {
    PostMetadata current = existing == null ? null : existing.metadata();
    String title = resolveTitle(requestedTitle, current, sourceTitle);
    String slug = resolveSlug(requestedSlug, existing);
    String summary =
        requestedSummary != null ? requestedSummary : (current != null ? current.summary() : "");
    List<BlogTag> tags =
        requestedTags != null
            ? resolveTags(owner, requestedTags)
            : (current != null ? current.tags() : List.of());
    boolean pinned =
        requestedPinned != null ? requestedPinned : (current != null && current.pinned());
    String coverAssetId = resolveCover(requestedCoverAssetId, clearCover, current);
    List<String> downloadAssetIds =
        requestedDownloadAssetIds != null
            ? requestedDownloadAssetIds
            : (current != null ? current.downloadAssetIds() : List.of());
    return new PostMetadata(title, slug, summary, tags, pinned, coverAssetId, downloadAssetIds);
  }

  private List<BlogTag> resolveTags(String owner, List<BlogTagView> requested) {
    List<BlogTag> resolved = new ArrayList<>(requested.size());
    for (BlogTagView input : requested) {
      String name = PublishingRules.text(input.name(), 50, false).strip();
      String slug =
          StringUtils.isNotBlank(input.slug())
              ? PublishingRules.slug(input.slug().strip())
              : resolveOrDeriveTagSlug(owner, name);
      resolved.add(new BlogTag(name, slug));
    }
    return List.copyOf(resolved);
  }

  private String resolveOrDeriveTagSlug(String owner, String tagName) {
    String normalizedTarget = normalizeTagName(tagName);
    PageResult<ManagementTag> matches = tagService.list(owner, tagName, 1, TAG_LOOKUP_PAGE_SIZE);
    for (ManagementTag candidate : matches.items()) {
      if (matchesTagName(candidate, normalizedTarget)) {
        return candidate.slug();
      }
    }
    String ascii =
        Normalizer.normalize(tagName, Normalizer.Form.NFKC)
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", "-")
            .replaceAll("^-+|-+$", "");
    if (ascii.length() > MAX_SLUG_LENGTH) {
      ascii = ascii.substring(0, MAX_SLUG_LENGTH).replaceAll("-+$", "");
    }
    String slug =
        ascii.isEmpty()
            ? DERIVED_TAG_PREFIX + DigestUtils.sha256Hex(tagName).substring(0, 10)
            : ascii;
    return PublishingRules.slug(slug);
  }

  private static boolean matchesTagName(ManagementTag candidate, String normalizedTarget) {
    if (normalizeTagName(candidate.name()).equals(normalizedTarget)) {
      return true;
    }
    return candidate.names().stream()
        .anyMatch(alias -> normalizeTagName(alias).equals(normalizedTarget));
  }

  private static String normalizeTagName(String value) {
    return Normalizer.normalize(value, Normalizer.Form.NFKC).trim().toLowerCase(Locale.ROOT);
  }

  private static String resolveTitle(
      String requestedTitle, PostMetadata current, String sourceTitle) {
    if (requestedTitle != null) {
      return requestedTitle.strip();
    }
    if (current != null) {
      return current.title();
    }
    return sourceTitle == null ? "" : sourceTitle.strip();
  }

  private static String resolveSlug(String requestedSlug, PostRecord existing) {
    if (requestedSlug != null) {
      return requestedSlug.strip();
    }
    if (existing != null && existing.fixedSlug() != null) {
      return existing.fixedSlug();
    }
    if (existing != null) {
      return existing.metadata().slug();
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  private static String resolveCover(
      String requestedCoverAssetId, boolean clearCover, PostMetadata current) {
    if (clearCover) {
      return null;
    }
    if (requestedCoverAssetId != null) {
      return requestedCoverAssetId.isBlank() ? null : requestedCoverAssetId.trim();
    }
    return current == null ? null : current.coverAssetId();
  }

  private static boolean hasMetadataChange(UpdateMetaCommand command) {
    return command.title() != null
        || command.slug() != null
        || command.summary() != null
        || command.tags() != null
        || command.pinned() != null
        || command.coverAssetId() != null
        || command.clearCover()
        || command.downloadAssetIds() != null;
  }

  private ShareSummary toShareSummary(String owner, DocumentShareView view) {
    List<DocumentReference> refs = knowledge.listOwnedDocuments(owner, List.of(view.documentId()));
    DocumentReference ref = refs.isEmpty() ? null : refs.getFirst();
    String title = ref == null ? "" : ref.title();
    boolean active = ref != null && !ref.trashed();
    ShareSummary summary =
        ShareSummary.builder()
            .id(view.id())
            .documentId(view.documentId())
            .documentTitle(title)
            .documentActive(active)
            .url(view.url())
            .enabled(view.enabled())
            .expired(view.expired())
            .expiresAt(view.expiresAt())
            .revision(view.revision())
            .createdAt(view.createdAt())
            .updatedAt(view.updatedAt())
            .build();
    return summary;
  }

  private static ShareSummary toShareSummary(DocumentShareItem item) {
    ShareSummary summary =
        ShareSummary.builder()
            .id(item.id())
            .documentId(item.documentId())
            .documentTitle(item.documentTitle())
            .documentActive(item.documentActive())
            .url(item.url())
            .enabled(item.enabled())
            .expired(item.expired())
            .expiresAt(item.expiresAt())
            .revision(item.revision())
            .createdAt(item.createdAt())
            .updatedAt(item.updatedAt())
            .build();
    return summary;
  }

  private static PostSummary toPostSummary(PostRecord post, String siteKey) {
    PostMetadata meta = post.metadata();
    List<BlogTagView> tags =
        meta.tags().stream().map(tag -> new BlogTagView(tag.name(), tag.slug())).toList();
    String status = deriveStatus(post);
    String publicPath =
        post.currentVersionId() != null && post.fixedSlug() != null && siteKey != null
            ? PublishingRules.PUBLIC_BLOG_PATH_PREFIX + siteKey + "/" + post.fixedSlug()
            : null;
    PostSummary summary =
        PostSummary.builder()
            .id(post.id())
            .documentId(post.sourceDocumentId())
            .title(meta.title())
            .slug(meta.slug())
            .fixedSlug(post.fixedSlug())
            .summary(meta.summary())
            .status(status)
            .tags(tags)
            .pinned(meta.pinned())
            .coverAssetId(meta.coverAssetId())
            .revision(post.revision())
            .publishedAt(post.publishedAt())
            .publicPath(publicPath)
            .build();
    return summary;
  }

  private static String deriveStatus(PostRecord post) {
    if (post.currentVersionId() != null) {
      return PublicationStatus.PUBLISHED.getCode();
    }
    return post.fixedSlug() != null
        ? PublicationStatus.WITHDRAWN.getCode()
        : PublicationStatus.UNPUBLISHED.getCode();
  }

  private static String siteKeyOf(SiteRecord site) {
    return site == null ? null : site.draft().siteKey();
  }

  private static String resolveOperationId(String operationId) {
    if (StringUtils.isBlank(operationId)) {
      return UUID.randomUUID().toString();
    }
    return PublishingRules.uuid(operationId.trim());
  }

  private static String requireOwner(String ownerId) {
    if (StringUtils.isBlank(ownerId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ownerId;
  }

  private static String requireNonBlank(String value) {
    if (StringUtils.isBlank(value)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.trim();
  }

  private static String normalizeFilter(String value) {
    return value == null ? "" : value.trim();
  }
}
