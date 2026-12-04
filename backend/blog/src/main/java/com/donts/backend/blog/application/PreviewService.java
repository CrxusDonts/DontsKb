package com.donts.backend.blog.application;

import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.application.render.BlogHtmlEmbed;
import com.donts.backend.blog.application.render.BlogRenderer;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PreviewService {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  /** 读取可信归属的知识文档快照。 */
  private final KnowledgeApi knowledge;

  /** 将快照正文投影为安全的公开内容。 */
  private final BlogRenderer renderer;

  /** 用于预览有效期与发布时刻的可信时钟。 */
  private final Clock clock;

  /** 在调用方事务中校验发布对象的归属和状态。 */
  private final PublishingAccess access;

  /** 负责媒体清单、授权与完整性校验。 */
  private final PublicationMedia media;

  @Transactional
  public PublicationSnapshot preparePost(
      String owner, String postId, long baseRevision, long sourceRevision) {
    return preparePostView(owner, postId, baseRevision, sourceRevision).preview();
  }

  @Transactional
  public RenderedPreview preparePostView(
      String owner, String postId, long baseRevision, long sourceRevision) {
    store.lockOwner(owner);
    SiteRecord site = access.requiredSite(owner);
    PostRecord post = access.requiredPost(owner, postId);
    if (post.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    DocumentSnapshot source = knowledge.readSnapshot(owner, post.sourceDocumentId());
    if (source.revision() != sourceRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    String id = UUID.randomUUID().toString();
    List<MediaBinding> media =
        this.media.manifest(
            owner,
            source.content(),
            post.metadata().coverAssetId(),
            post.metadata().downloadAssetIds(),
            false);
    List<String> targets = renderer.internalTargets(source.content());
    DocumentContent content = source.content();
    String publicPrefix = PublicationMedia.mediaPrefix(site.draft().siteKey(), id);
    List<PostRecord> publishedTargets = store.publishedTargets(owner, targets);
    Map<String, BlogHtmlEmbed> inlineHtml = this.media.inlineHtml(owner, content, media);
    ContentProjection projection =
        renderer.render(
            content, publicPrefix, media, publishedTargets, site.draft().siteKey(), inlineHtml);
    PublicationSnapshot.PublicationSnapshotBuilder builder =
        PublicationSnapshot.builder()
            .id(id)
            .ownerId(owner)
            .siteId(site.id())
            .postId(post.id())
            .kind(PublicationKind.POST.getCode())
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
    String previewHtml =
        renderer
            .render(
                content,
                previewMediaPrefix(id),
                media,
                publishedTargets,
                site.draft().siteKey(),
                inlineHtml)
            .html();
    return new RenderedPreview(preview, previewHtml);
  }

  @Transactional
  public PublicationSnapshot prepareSite(String owner, long baseRevision) {
    return prepareSiteView(owner, baseRevision).preview();
  }

  @Transactional
  public RenderedPreview prepareSiteView(String owner, long baseRevision) {
    store.lockOwner(owner);
    SiteRecord site = access.requiredSite(owner);
    if (site.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    String id = UUID.randomUUID().toString();
    List<MediaBinding> media =
        this.media.manifest(
            owner, site.draft().about(), site.draft().avatarAssetId(), List.of(), true);
    DocumentContent content = site.draft().about();
    String publicPrefix = PublicationMedia.mediaPrefix(site.draft().siteKey(), id);
    List<String> targets = renderer.internalTargets(site.draft().about());
    List<PostRecord> publishedTargets = store.publishedTargets(owner, targets);
    Map<String, BlogHtmlEmbed> inlineHtml = this.media.inlineHtml(owner, content, media);
    ContentProjection projection =
        renderer.render(
            content, publicPrefix, media, publishedTargets, site.draft().siteKey(), inlineHtml);
    PublicationSnapshot.PublicationSnapshotBuilder builder =
        PublicationSnapshot.builder()
            .id(id)
            .ownerId(owner)
            .siteId(site.id())
            .postId(null)
            .kind(PublicationKind.SITE.getCode())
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
    String previewHtml =
        renderer
            .render(
                content,
                previewMediaPrefix(id),
                media,
                publishedTargets,
                site.draft().siteKey(),
                inlineHtml)
            .html();
    return new RenderedPreview(preview, previewHtml);
  }

  @Transactional(readOnly = true)
  public PublicationSnapshot preview(String owner, String id) {
    return access.requiredPreview(owner, id);
  }

  @Transactional(readOnly = true)
  public RenderedPreview previewView(String owner, String id) {
    PublicationSnapshot preview = access.requiredPreview(owner, id);
    SiteRecord site = access.requiredSite(owner);
    DocumentContent content =
        preview.kindEnum() == PublicationKind.POST
            ? preview.source().content()
            : preview.site().about();
    List<MediaBinding> resources = preview.resources();
    List<String> targets = renderer.internalTargets(content);
    List<PostRecord> publishedTargets = store.publishedTargets(owner, targets);
    Map<String, BlogHtmlEmbed> inlineHtml = this.media.inlineHtml(owner, content, resources);
    String previewHtml =
        renderer
            .render(
                content,
                previewMediaPrefix(preview.id()),
                resources,
                publishedTargets,
                site.draft().siteKey(),
                inlineHtml)
            .html();
    return new RenderedPreview(preview, previewHtml);
  }

  private static String previewMediaPrefix(String previewId) {
    return "/api/v1/publishing/previews/" + previewId + "/media/";
  }
}
