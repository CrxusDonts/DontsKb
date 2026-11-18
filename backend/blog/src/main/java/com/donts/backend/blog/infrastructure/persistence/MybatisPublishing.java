package com.donts.backend.blog.infrastructure.persistence;

import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.infrastructure.persistence.PublishingMapper.OperationRow;
import com.donts.backend.blog.infrastructure.persistence.PublishingMapper.PostRow;
import com.donts.backend.blog.infrastructure.persistence.PublishingMapper.PublishedRow;
import com.donts.backend.blog.infrastructure.persistence.PublishingMapper.SiteRow;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisPublishing implements PublishingRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "blog";

  /**
   * 本模块数据库适配，不访问其他业务的持久化对象。
   */
  private final PublishingMapper mapper;

  /**
   * 账号存在性与串行化咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public void lockOwner(String ownerId) {
    if (!ownerLocks.lockOwner(LOCK_SCOPE, ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public Optional<SiteRecord> site(String owner) {
    SiteRow row = mapper.site(owner);
    return Optional.ofNullable(row).map(this::site);
  }

  @Override
  public Optional<SiteRecord> siteByKey(String key) {
    SiteRow row = mapper.siteByKey(key);
    return Optional.ofNullable(row).map(this::site);
  }

  @Override
  public void saveSite(SiteRecord site) {
    try {
      String draftJson = JsonUtils.toJson(site.draft());
      mapper.saveSite(
          site.id(),
          site.ownerId(),
          site.draft().siteKey(),
          site.revision(),
          draftJson,
          site.currentVersionId());
    } catch (DataIntegrityViolationException _) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public Optional<PostRecord> post(String owner, String id) {
    PostRow row = mapper.post(owner, id);
    return Optional.ofNullable(row).map(this::post);
  }

  @Override
  public Optional<PostRecord> postForSource(String owner, String id) {
    PostRow row = mapper.postForSource(owner, id);
    return Optional.ofNullable(row).map(this::post);
  }

  @Override
  public void savePost(PostRecord post) {
    try {
      String metadataJson = JsonUtils.toJson(post.metadata());
      PostRow row =
          PostRow.builder()
              .id(post.id())
              .ownerId(post.ownerId())
              .siteId(post.siteId())
              .sourceDocumentId(post.sourceDocumentId())
              .revision(post.revision())
              .metadata(metadataJson)
              .currentVersionId(post.currentVersionId())
              .fixedSlug(post.fixedSlug())
              .publishedAt(post.publishedAt())
              .build();
      mapper.savePost(row);
    } catch (DataIntegrityViolationException _) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public Page<PostRecord> managementPosts(
      String owner, String query, String status, String tag, int page, int size) {
    List<PostRow> rows =
        mapper.management(owner, query, status, tag, size, (long) (page - 1) * size);
    List<PostRecord> posts = rows.stream().map(this::post).toList();
    long total = mapper.managementCount(owner, query, status, tag);
    return new Page<>(posts, total, page, size);
  }

  @Override
  public void savePreview(PublicationSnapshot preview) {
    String previewJson = JsonUtils.toJson(preview);
    mapper.preview(
        preview.id(),
        preview.ownerId(),
        preview.siteId(),
        preview.postId(),
        previewJson,
        preview.expiresAt());
    if (!preview.resources().isEmpty()) {
      mapper.previewAssets(preview.id(), preview.ownerId(), preview.resources());
    }
  }

  @Override
  public Optional<PublicationSnapshot> preview(String owner, String id) {
    String snapshot = mapper.previewOwned(owner, id);
    return Optional.ofNullable(snapshot)
        .map(value -> JsonUtils.fromJson(value, PublicationSnapshot.class));
  }

  @Override
  public boolean consumePreview(String owner, String id) {
    return mapper.consume(owner, id) == 1;
  }

  @Override
  public void saveVersion(PublicationSnapshot snapshot, Instant published) {
    String snapshotJson = JsonUtils.toJson(snapshot);
    mapper.version(snapshot, snapshotJson, published);
    if (!snapshot.resources().isEmpty()) {
      mapper.versionAssets(snapshot.id(), snapshot.ownerId(), snapshot.resources());
    }
  }

  @Override
  public Optional<PublicationSnapshot> version(String owner, String id) {
    String snapshot = mapper.versionOwned(owner, id);
    return Optional.ofNullable(snapshot)
        .map(value -> JsonUtils.fromJson(value, PublicationSnapshot.class));
  }

  @Override
  public long nextVersion(String owner, String subject) {
    return mapper.nextVersion(owner, subject);
  }

  @Override
  public Optional<Operation> operation(String owner, String operation) {
    OperationRow operationRow = mapper.operation(owner, operation);
    return Optional.ofNullable(operationRow)
        .map(
            row -> {
              PublicationReceipt receipt =
                  JsonUtils.fromJson(row.receipt(), PublicationReceipt.class);
              return new Operation(row.requestHash(), receipt);
            });
  }

  @Override
  public void saveOperation(
      String owner, String operation, String hash, PublicationReceipt receipt) {
    String receiptJson = JsonUtils.toJson(receipt);
    mapper.operationSave(owner, operation, hash, receiptJson);
  }

  @Override
  public boolean publicPageExists(String siteKey, String slug) {
    return mapper.publicPageExists(siteKey, slug);
  }

  @Override
  public Page<Published> publicPosts(
      String site, String query, String tag, boolean chronological, int page, int size) {
    List<PublishedRow> rows =
        mapper.publicPosts(site, query, tag, chronological, size, (long) (page - 1) * size);
    List<Published> posts = rows.stream().map(this::published).toList();
    long total = mapper.publicCount(site, query, tag);
    return new Page<>(posts, total, page, size);
  }

  @Override
  public Optional<Published> publicPost(String site, String slug) {
    PublishedRow row = mapper.publicPost(site, slug);
    return Optional.ofNullable(row).map(this::published);
  }

  @Override
  public Optional<Published> publicVersion(String site, String id) {
    PublishedRow row = mapper.publicVersion(site, id);
    return Optional.ofNullable(row).map(this::published);
  }

  @Override
  public Page<TagCount> publicTags(String site, int page, int size) {
    List<TagCount> tags = mapper.tags(site, size, (long) (page - 1) * size);
    long total = mapper.tagsCount(site);
    return new Page<>(tags, total, page, size);
  }

  @Override
  public List<PostRecord> publishedTargets(String owner, List<String> ids) {
    if (ids.isEmpty()) {
      return List.of();
    }
    List<PostRow> rows = mapper.targets(owner, ids);
    return rows.stream().map(this::post).toList();
  }

  private SiteRecord site(SiteRow row) {
    SiteConfig draft = JsonUtils.fromJson(row.draft(), SiteConfig.class);
    return new SiteRecord(row.id(), row.ownerId(), row.revision(), draft, row.currentVersionId());
  }

  private PostRecord post(PostRow row) {
    PostMetadata metadata = JsonUtils.fromJson(row.metadata(), PostMetadata.class);
    return new PostRecord(
        row.id(),
        row.ownerId(),
        row.siteId(),
        row.sourceDocumentId(),
        row.revision(),
        metadata,
        row.currentVersionId(),
        row.fixedSlug(),
        row.publishedAt());
  }

  private Published published(PublishedRow row) {
    PublicationSnapshot snapshot = JsonUtils.fromJson(row.snapshot(), PublicationSnapshot.class);
    return new Published(snapshot, row.publishedAt(), row.firstPublishedAt());
  }
}
