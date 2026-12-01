package com.donts.backend.blog.domain.repository;

import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.PublicationReceipt;
import com.donts.backend.blog.domain.model.PublicationSnapshot;
import com.donts.backend.blog.domain.model.SiteRecord;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * 在事务中保存发布数据；公开读取只能通过当前发布指针。
 */
public interface PublishingRepository {
  void lockOwner(String ownerId);

  Optional<SiteRecord> site(String ownerId);

  Optional<SiteRecord> siteByKey(String siteKey);

  void saveSite(SiteRecord site);

  Optional<PostRecord> post(String ownerId, String id);

  Optional<PostRecord> postForSource(String ownerId, String sourceId);

  void savePost(PostRecord post);

  Page<PostRecord> managementPosts(
      String ownerId, String query, String status, String tag, int page, int pageSize);

  void savePreview(PublicationSnapshot preview);

  Optional<PublicationSnapshot> preview(String ownerId, String id);

  boolean consumePreview(String ownerId, String id);

  void saveVersion(PublicationSnapshot snapshot, Instant publishedAt);

  Optional<PublicationSnapshot> version(String ownerId, String id);

  long nextVersion(String ownerId, String subjectId);

  Optional<Operation> operation(String ownerId, String operationId);

  void saveOperation(
      String ownerId, String operationId, String requestHash, PublicationReceipt receipt);

  boolean publicPageExists(String siteKey, String slug);

  /** 摘要分页保留计算阅读时间和封面所需的数据，省略投影 HTML。详情由 publicPost 读取。 */
  Page<Published> publicPosts(
      String siteKey, String query, String tag, boolean chronological, int page, int pageSize);

  Optional<Published> publicPost(String siteKey, String slug);

  Optional<Published> publicVersion(String siteKey, String versionId);

  Page<TagCount> publicTags(String siteKey, int page, int pageSize);

  List<PostRecord> publishedTargets(String ownerId, List<String> documentIds);

  /**
   * 操作回执与请求摘要，防止操作号复用到不同输入。
   *
   * @param requestHash 请求摘要
   * @param receipt     已提交回执
   */
  record Operation(String requestHash, PublicationReceipt receipt) {}

  /**
   * 已经当前公开指针授权的独立快照。
   *
   * @param snapshot         不可变版本
   * @param publishedAt      本次公开时刻
   * @param firstPublishedAt 文章首次公开时刻
   */
  record Published(PublicationSnapshot snapshot, Instant publishedAt, Instant firstPublishedAt) {}

  /**
   * 当前公开标签计数。
   *
   * @param name  标签显示名称
   * @param slug  稳定筛选路径
   * @param count 当前公开文章数量
   */
  record TagCount(String name, String slug, long count) {}

  /**
   * 仓储查询的纯Java分页值，不让领域依赖HTTP公共DTO。
   *
   * @param items    当前页
   * @param total    总量
   * @param page     页码
   * @param pageSize 每页数量
   * @param <T>      领域读值
   */
  record Page<T>(List<T> items, long total, int page, int pageSize) {
    public Page {
      items = List.copyOf(items);
    }
  }
}
