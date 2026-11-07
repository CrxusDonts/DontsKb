package com.donts.backend.publishing.infrastructure.persistence;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.core.BusinessException;
import com.donts.backend.core.ErrorCode;
import com.donts.backend.publishing.domain.model.PostMetadata;
import com.donts.backend.publishing.domain.model.PostRecord;
import com.donts.backend.publishing.domain.model.PublicationReceipt;
import com.donts.backend.publishing.domain.model.PublicationSnapshot;
import com.donts.backend.publishing.domain.model.SiteConfig;
import com.donts.backend.publishing.domain.model.SiteRecord;
import com.donts.backend.publishing.domain.repository.PublishingRepository;
import com.donts.backend.publishing.infrastructure.persistence.PublishingMapper.PostRow;
import com.donts.backend.publishing.infrastructure.persistence.PublishingMapper.PublishedRow;
import com.donts.backend.publishing.infrastructure.persistence.PublishingMapper.SiteRow;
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
   * 本模块数据库适配，不访问其他业务的持久化对象。
   */
  private final PublishingMapper mapper;

  @Override
  public void lockOwner(String ownerId) {
    if (mapper.lockOwner(ownerId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public Optional<SiteRecord> site(String owner) {
    return Optional.ofNullable(mapper.site(owner)).map(this::site);
  }

  @Override
  public Optional<SiteRecord> siteByKey(String key) {
    return Optional.ofNullable(mapper.siteByKey(key)).map(this::site);
  }

  @Override
  public void saveSite(SiteRecord site) {
    try {
      mapper.saveSite(
          site.id(),
          site.ownerId(),
          site.draft().siteKey(),
          site.revision(),
          JsonUtils.toJson(site.draft()),
          site.currentVersionId());
    } catch (DataIntegrityViolationException conflict) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public Optional<PostRecord> post(String owner, String id) {
    return Optional.ofNullable(mapper.post(owner, id)).map(this::post);
  }

  @Override
  public Optional<PostRecord> postForSource(String owner, String id) {
    return Optional.ofNullable(mapper.postForSource(owner, id)).map(this::post);
  }

  @Override
  public void savePost(PostRecord post) {
    try {
      mapper.savePost(
          post.id(),
          post.ownerId(),
          post.siteId(),
          post.sourceDocumentId(),
          post.revision(),
          JsonUtils.toJson(post.metadata()),
          post.currentVersionId(),
          post.fixedSlug(),
          post.publishedAt());
    } catch (DataIntegrityViolationException conflict) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public Page<PostRecord> managementPosts(
      String owner, String query, String status, String tag, int page, int size) {
    return new Page<>(
        mapper.management(owner, query, status, tag, size, (long) (page - 1) * size).stream()
            .map(this::post)
            .toList(),
        mapper.managementCount(owner, query, status, tag),
        page,
        size);
  }

  @Override
  public void savePreview(PublicationSnapshot preview) {
    mapper.preview(
        preview.id(),
        preview.ownerId(),
        preview.siteId(),
        preview.postId(),
        JsonUtils.toJson(preview),
        preview.expiresAt());
    if (!preview.resources().isEmpty()) {
      mapper.previewAssets(preview.id(), preview.ownerId(), preview.resources());
    }
  }

  @Override
  public Optional<PublicationSnapshot> preview(String owner, String id) {
    return Optional.ofNullable(mapper.previewOwned(owner, id))
        .map(value -> JsonUtils.fromJson(value, PublicationSnapshot.class));
  }

  @Override
  public boolean consumePreview(String owner, String id) {
    return mapper.consume(owner, id) == 1;
  }

  @Override
  public void saveVersion(PublicationSnapshot snapshot, Instant published) {
    mapper.version(
        snapshot.id(),
        snapshot.ownerId(),
        snapshot.siteId(),
        snapshot.postId(),
        snapshot.version(),
        JsonUtils.toJson(snapshot),
        snapshot.projection().text(),
        published);
    if (!snapshot.resources().isEmpty()) {
      mapper.versionAssets(snapshot.id(), snapshot.ownerId(), snapshot.resources());
    }
  }

  @Override
  public Optional<PublicationSnapshot> version(String owner, String id) {
    return Optional.ofNullable(mapper.versionOwned(owner, id))
        .map(value -> JsonUtils.fromJson(value, PublicationSnapshot.class));
  }

  @Override
  public long nextVersion(String owner, String subject) {
    return mapper.nextVersion(owner, subject);
  }

  @Override
  public Optional<Operation> operation(String owner, String operation) {
    return Optional.ofNullable(mapper.operation(owner, operation))
        .map(
            row ->
                new Operation(
                    row.requestHash(),
                    JsonUtils.fromJson(row.receipt(), PublicationReceipt.class)));
  }

  @Override
  public void saveOperation(
      String owner, String operation, String hash, PublicationReceipt receipt) {
    mapper.operationSave(owner, operation, hash, JsonUtils.toJson(receipt));
  }

  @Override
  public Page<Published> publicPosts(
      String site, String query, String tag, boolean chronological, int page, int size) {
    return new Page<>(
        mapper.publicPosts(site, query, tag, chronological, size, (long) (page - 1) * size).stream()
            .map(this::published)
            .toList(),
        mapper.publicCount(site, query, tag),
        page,
        size);
  }

  @Override
  public Optional<Published> publicPost(String site, String slug) {
    return Optional.ofNullable(mapper.publicPost(site, slug)).map(this::published);
  }

  @Override
  public Optional<Published> publicVersion(String site, String id) {
    return Optional.ofNullable(mapper.publicVersion(site, id)).map(this::published);
  }

  @Override
  public Page<TagCount> publicTags(String site, int page, int size) {
    return new Page<>(
        mapper.tags(site, size, (long) (page - 1) * size), mapper.tagsCount(site), page, size);
  }

  @Override
  public List<PostRecord> publishedTargets(String owner, List<String> ids) {
    return ids.isEmpty() ? List.of() : mapper.targets(owner, ids).stream().map(this::post).toList();
  }

  private SiteRecord site(SiteRow row) {
    return new SiteRecord(
        row.id(),
        row.ownerId(),
        row.revision(),
        JsonUtils.fromJson(row.draft(), SiteConfig.class),
        row.currentVersionId());
  }

  private PostRecord post(PostRow row) {
    return new PostRecord(
        row.id(),
        row.ownerId(),
        row.siteId(),
        row.sourceDocumentId(),
        row.revision(),
        JsonUtils.fromJson(row.metadata(), PostMetadata.class),
        row.currentVersionId(),
        row.fixedSlug(),
        row.publishedAt());
  }

  private Published published(PublishedRow row) {
    return new Published(
        JsonUtils.fromJson(row.snapshot(), PublicationSnapshot.class),
        row.publishedAt(),
        row.firstPublishedAt());
  }
}
