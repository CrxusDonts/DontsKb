package com.donts.backend.blog.domain.model;

import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 有界可确认的发布预览；确认后作为不可变版本保存。
 *
 * @param id           预览与版本标识
 * @param ownerId      可信归属
 * @param siteId       所属站点
 * @param postId       文章标识，站点预览为空
 * @param kind         post或site
 * @param baseRevision 发布资料修订
 * @param siteRevision 预览时站点修订，关闭或编辑站点会使确认失效
 * @param source       私人来源的独立快照
 * @param metadata     文章资料快照
 * @param site         站点资料快照
 * @param projection   可检查公开投影
 * @param resources    资源保留及匿名授权清单
 * @param version      当前主体递增公开版本
 * @param expiresAt    预览到期时间
 */
@Builder
public record PublicationSnapshot(
    String id,
    String ownerId,
    String siteId,
    String postId,
    String kind,
    long baseRevision,
    long siteRevision,
    DocumentSnapshot source,
    PostMetadata metadata,
    SiteConfig site,
    ContentProjection projection,
    List<MediaBinding> resources,
    long version,
    Instant expiresAt) {
  /**
   * 文章快照类型的稳定协议编码。
   */
  public static final String KIND_POST = "post";

  /**
   * 站点快照类型的稳定协议编码。
   */
  public static final String KIND_SITE = "site";

  public PublicationSnapshot {
    resources = List.copyOf(resources);
  }
}
