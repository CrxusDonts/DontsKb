package com.donts.backend.blog.application;

import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Page;
import com.donts.backend.blog.domain.repository.PublishingRepository.Published;
import com.donts.backend.blog.domain.repository.PublishingRepository.TagCount;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PublicBlogService {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  /** 在调用方事务中校验发布对象的归属和状态。 */
  private final PublishingAccess access;

  /** 只校验当前公开指针，不读取或反序列化发布快照。 */
  @Transactional(readOnly = true)
  public void requirePublicPage(String key, String slug) {
    PublishingRules.slug(key);
    if (slug != null) PublishingRules.slug(slug);
    if (!store.publicPageExists(key, slug)) throw new BusinessException(ErrorCode.NOT_FOUND);
  }

  @Transactional(readOnly = true)
  public PublicBlogSite publicSite(String key) {
    SiteRecord site = access.publicSiteRecord(key);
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
    access.publicSiteRecord(key);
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
  public PageResult<PublicBlogPostSummary> publicSearch(
      String key, String query, int page, int size) {
    String term = query.trim();
    if (query.isBlank()) {
      PublishingRules.page(page, size);
      requirePublicPage(key, null);
      return new PageResult<>(List.of(), 0, page, size);
    }
    return publicPosts(key, term, "", true, page, size);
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
                  PublicationMedia.mediaPrefix(key, version.id()) + binding.key()));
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
    access.publicSiteRecord(key);
    PublishingRules.page(page, size);
    Page<TagCount> result = store.publicTags(key, page, size);
    return new PageResult<>(result.items(), result.total(), page, size);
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
        .map(resource -> PublicationMedia.mediaPrefix(key, version.id()) + resource.key())
        .findFirst()
        .orElse(null);
  }
}
