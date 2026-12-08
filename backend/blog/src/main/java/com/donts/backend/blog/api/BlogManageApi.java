package com.donts.backend.blog.api;

import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import lombok.Builder;

/**
 * 博客发布与文章私密分享的跨模块公开管理契约；所有读写均严格按可信 owner 校验归属。
 *
 * <p>高敏感对外动作（{@link #publish} 与 {@link #createShare}）须由上层审批机制强制人工确认。
 */
public interface BlogManageApi {
  /**
   * 分页查询归属账号的博客文章草稿与已发布列表摘要。
   *
   * @param ownerId 可信账号标识
   * @param query 可选标题关键词（null 或空白表示不过滤）
   * @param status 可选发布状态过滤（published | unpublished | withdrawn，null 或空白表示全部）
   * @param tag 可选标签 slug 过滤（null 或空白表示全部）
   * @param page 页码（从 1 开始）
   * @param pageSize 每页条数（1..100）
   * @return 博客文章摘要分页结果
   */
  PageResult<PostSummary> listPosts(
      String ownerId, String query, String status, String tag, int page, int pageSize);

  /**
   * 按来源知识文档标识读取该文档对应的博客发布状态与草稿详情。
   *
   * @param ownerId 可信账号标识
   * @param documentId 知识文档标识
   * @return 文档与博客发布关联详情
   */
  PostDetail getPost(String ownerId, String documentId);

  /**
   * 分页查询归属账号的博客公开标签目录与使用计数。
   *
   * @param ownerId 可信账号标识
   * @param query 可选标签搜索词（null 或空白表示全部）
   * @param page 页码（从 1 开始）
   * @param pageSize 每页条数（1..100）
   * @return 标签目录分页结果
   */
  PageResult<TagSummary> listTags(String ownerId, String query, int page, int pageSize);

  /**
   * 查询归属账号的文章私密只读分享链接；提供 {@code documentId} 时校验文档归属并仅返回该文档分享。
   *
   * @param ownerId 可信账号标识
   * @param documentId 可选文档标识（null 或空白时列出该账号全部文章分享）
   * @return 私密分享摘要列表
   */
  List<ShareSummary> listShares(String ownerId, String documentId);

  /**
   * 将归属知识文档发布或重新发布到公开博客（原子执行草稿更新、预览生成与不可变版本发布）。
   *
   * @param ownerId 可信账号标识
   * @param command 发布指令（含文档标识与可选公开元数据）
   * @return 发布回执摘要
   */
  PublishResult publish(String ownerId, PublishCommand command);

  /**
   * 撤回已公开发布的博客文章，使其立即从公开博客下线（保留草稿与历史快照）。
   *
   * @param ownerId 可信账号标识
   * @param command 撤回指令（提供 documentId 或 postId 之一）
   * @return 撤回回执摘要
   */
  PublishResult unpublish(String ownerId, UnpublishCommand command);

  /**
   * 更新博客文章的草稿元数据与公开标签（不改变当前已发布的不可变公开快照）。
   *
   * @param ownerId 可信账号标识
   * @param command 元数据更新指令
   * @return 更新后的博客文章摘要
   */
  PostSummary updateMeta(String ownerId, UpdateMetaCommand command);

  /**
   * 为归属活动知识文档创建或启用私密只读分享链接，支持可选过期时间。
   *
   * @param ownerId 可信账号标识
   * @param command 创建分享指令
   * @return 启用后的私密分享摘要（含可访问链接）
   */
  ShareSummary createShare(String ownerId, CreateShareCommand command);

  /**
   * 撤销归属知识文档的私密只读分享链接，使其访问令牌立即永久失效。
   *
   * @param ownerId 可信账号标识
   * @param documentId 知识文档标识
   */
  void revokeShare(String ownerId, String documentId);

  /**
   * 公开博客标签值对象。
   *
   * @param name 标签显示名称（1..50 字符）
   * @param slug 可选稳定标签路径（写入时省略将优先复用已有同名标签 slug 或按名称派生）
   */
  record BlogTagView(String name, String slug) {}

  /**
   * 博客管理标签聚合条目。
   *
   * @param name 同 slug 标签的代表名称
   * @param slug 聚合标签路径
   * @param names 同 slug 出现的全部名称
   * @param count 包含该标签的博客草稿数量
   */
  record TagSummary(String name, String slug, List<String> names, long count) {
    public TagSummary {
      names = names == null ? List.of() : List.copyOf(names);
    }
  }

  /**
   * 博客文章管理摘要。
   *
   * @param id 博客文章标识
   * @param documentId 来源知识文档标识
   * @param title 公开标题
   * @param slug 当前草稿路径
   * @param fixedSlug 首次发布冻结的路径（未发布过时为 null）
   * @param summary 文章摘要
   * @param status 发布状态（published | unpublished | withdrawn）
   * @param tags 公开标签列表
   * @param pinned 是否置顶
   * @param coverAssetId 封面附件标识（无封面时为 null）
   * @param revision 管理资料 CAS 修订号
   * @param publishedAt 首次发布时刻（未发布过时为 null）
   * @param publicPath 当前公开路径（已发布且站点已配置时为 /blog/{siteKey}/{fixedSlug}，否则为 null）
   */
  @Builder
  record PostSummary(
      String id,
      String documentId,
      String title,
      String slug,
      String fixedSlug,
      String summary,
      String status,
      List<BlogTagView> tags,
      boolean pinned,
      String coverAssetId,
      long revision,
      Instant publishedAt,
      String publicPath) {
    public PostSummary {
      tags = copyNonNullList(tags, List.of());
    }
  }

  /**
   * 来源文档对应的博客发布详情。
   *
   * @param documentId 知识文档标识
   * @param sourceTitle 当前源文档标题
   * @param sourceRevision 当前源文档修订号
   * @param publishedSourceRevision 当前已发布版本对应的源文档修订号（未发布时为 null）
   * @param siteConfigured 账号是否已配置博客站点
   * @param sitePublished 账号博客站点当前是否已公开发布
   * @param post 对应的博客文章摘要（尚未创建发布草稿时为 null）
   * @param downloadAssetIds 明确允许匿名下载的附件标识列表
   */
  @Builder
  record PostDetail(
      String documentId,
      String sourceTitle,
      long sourceRevision,
      Long publishedSourceRevision,
      boolean siteConfigured,
      boolean sitePublished,
      PostSummary post,
      List<String> downloadAssetIds) {
    public PostDetail {
      downloadAssetIds = copyNonNullList(downloadAssetIds, List.of());
    }
  }

  /**
   * 文章私密只读分享链接摘要。
   *
   * @param id 分享记录标识
   * @param documentId 源文档标识
   * @param documentTitle 源文档标题（已删除时为空字符串）
   * @param documentActive 源文档是否处于活动状态
   * @param url 完整私密只读分享链接
   * @param enabled 是否开启对外访问
   * @param expired 当前时刻是否已过期
   * @param expiresAt 可选过期时刻（永久有效时为 null）
   * @param revision 乐观锁修订号
   * @param createdAt 首次创建时间
   * @param updatedAt 最近更新时间
   */
  @Builder
  record ShareSummary(
      String id,
      String documentId,
      String documentTitle,
      boolean documentActive,
      String url,
      boolean enabled,
      boolean expired,
      Instant expiresAt,
      long revision,
      Instant createdAt,
      Instant updatedAt) {}

  /**
   * 博客文章发布或重新发布指令。
   *
   * @param documentId 归属知识文档标识（必填）
   * @param title 可选公开标题（首次发布省略时默认使用源文档标题，二次发布省略时沿用原草稿）
   * @param slug 可选文章路径（首次无草稿发布必填；已发布文章不可变更冻结 slug）
   * @param summary 可选摘要（省略时沿用原草稿或空字符串）
   * @param tags 可选公开标签列表（null 表示沿用原草稿，空列表表示清空标签）
   * @param pinned 可选是否置顶（null 表示沿用原草稿或 false）
   * @param coverAssetId 可选封面附件标识（null 表示沿用原草稿）
   * @param clearCover 为 true 时显式清空封面附件
   * @param downloadAssetIds 可选允许下载附件标识列表（null 表示沿用原草稿）
   * @param baseRevision 可选草稿 CAS 基线修订（null 时使用当前最新修订）
   * @param operationId 可选幂等操作 UUID（null 时自动生成）
   */
  @Builder
  record PublishCommand(
      String documentId,
      String title,
      String slug,
      String summary,
      List<BlogTagView> tags,
      Boolean pinned,
      String coverAssetId,
      boolean clearCover,
      List<String> downloadAssetIds,
      Long baseRevision,
      String operationId) {
    public PublishCommand {
      tags = copyNonNullList(tags, null);
      downloadAssetIds = copyNonNullList(downloadAssetIds, null);
    }
  }

  /**
   * 博客文章元数据更新指令；至少提供一项元数据变更字段。
   *
   * @param documentId 归属知识文档标识（必填）
   * @param title 可选公开标题
   * @param slug 可选文章路径（首次建草稿必填；已冻结 slug 不可更改）
   * @param summary 可选摘要
   * @param tags 可选公开标签列表（null 表示保留现值，空列表表示清空）
   * @param pinned 可选是否置顶
   * @param coverAssetId 可选封面附件标识
   * @param clearCover 为 true 时显式清空封面附件
   * @param downloadAssetIds 可选允许下载附件标识列表（null 表示保留现值）
   * @param baseRevision 可选草稿 CAS 基线修订（null 时使用当前最新修订）
   */
  @Builder
  record UpdateMetaCommand(
      String documentId,
      String title,
      String slug,
      String summary,
      List<BlogTagView> tags,
      Boolean pinned,
      String coverAssetId,
      boolean clearCover,
      List<String> downloadAssetIds,
      Long baseRevision) {
    public UpdateMetaCommand {
      tags = copyNonNullList(tags, null);
      downloadAssetIds = copyNonNullList(downloadAssetIds, null);
    }
  }

  /**
   * 博客文章撤回指令；{@code documentId} 与 {@code postId} 至少提供其一。
   *
   * @param documentId 可选来源知识文档标识
   * @param postId 可选博客文章标识
   * @param baseRevision 可选文章 CAS 基线修订（null 时使用当前修订）
   * @param operationId 可选幂等操作 UUID（null 时自动生成）
   */
  record UnpublishCommand(
      String documentId, String postId, Long baseRevision, String operationId) {}

  /**
   * 创建或启用文章私密只读分享链接指令。
   *
   * @param documentId 归属知识文档标识（必填）
   * @param expiresAt 可选未来过期时刻（null 表示永久有效）
   * @param baseRevision 可选 CAS 基线修订（null 时自动按当前状态解析）
   */
  record CreateShareCommand(String documentId, Instant expiresAt, Long baseRevision) {}

  /**
   * 发布或撤回执行回执摘要。
   *
   * @param postId 博客文章标识
   * @param documentId 来源知识文档标识
   * @param revision 最新管理修订号
   * @param versionId 不可变版本标识（撤回从未发布文章时可能为 null）
   * @param version 版本序号
   * @param status 结果状态（published | withdrawn）
   * @param publicPath 公开访问路径（撤回时为 null）
   * @param publishedAt 发布时刻（撤回时为 null）
   * @param slug 文章路径
   * @param title 文章标题
   */
  @Builder
  record PublishResult(
      String postId,
      String documentId,
      long revision,
      String versionId,
      long version,
      String status,
      String publicPath,
      Instant publishedAt,
      String slug,
      String title) {}

  private static <T> List<T> copyNonNullList(List<T> source, List<T> nullFallback) {
    if (source == null) {
      return nullFallback;
    }
    if (source.stream().anyMatch(Objects::isNull)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(source);
  }
}
