package com.donts.backend.knowledge.api;

import com.donts.backend.knowledge.api.dto.AttachmentView;
import com.donts.backend.knowledge.api.dto.BacklinkView;
import com.donts.backend.knowledge.api.dto.DocumentMutationResult;
import com.donts.backend.knowledge.api.dto.FavoriteStateView;
import com.donts.backend.knowledge.api.dto.NavigationStateView;
import com.donts.backend.knowledge.api.dto.OutboundLinkView;
import com.donts.backend.knowledge.api.dto.TagView;
import com.donts.backend.knowledge.api.dto.TrashPageView;
import com.donts.backend.knowledge.api.dto.TreeNodeView;
import com.donts.backend.knowledge.api.dto.VersionDetailView;
import com.donts.backend.knowledge.api.dto.VersionEntryView;
import com.donts.backend.knowledge.api.dto.VersionPageView;
import java.util.List;

/**
 * 知识库跨模块管理公共契约：提供文档树、标签、双向链接、版本历史、收藏导航、回收站与手工附件的安全可逆管理。
 *
 * <p>所有操作严格按可信归属账号隔离，不暴露物理永久删除、清空回收站或全局删除标签。
 */
public interface KnowledgeManageApi {
  /**
   * 读取当前账号规范化后的完整文档层级树。
   *
   * @param ownerId 可信账号标识
   * @return 树节点列表
   */
  List<TreeNodeView> tree(String ownerId);

  /**
   * 列出当前账号的个人标签（有界查询）。
   *
   * @param ownerId 可信账号标识
   * @param limit   返回数量上限（1..100）
   * @return 标签列表
   */
  List<TagView> listTags(String ownerId, int limit);

  /**
   * 读取指定归属活动文档当前绑定的标签列表。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @return 文档标签列表
   */
  List<TagView> documentTags(String ownerId, String documentId);

  /**
   * 查询指向指定归属活动文档的入站反向链接。
   *
   * @param ownerId    可信账号标识
   * @param documentId 目标文档标识
   * @param limit      返回数量上限（1..1000）
   * @return 反向链接列表
   */
  List<BacklinkView> backlinks(String ownerId, String documentId, int limit);

  /**
   * 读取指定归属活动文档正文中的出站文档链接。
   *
   * @param ownerId    可信账号标识
   * @param documentId 来源文档标识
   * @return 出站链接列表
   */
  List<OutboundLinkView> outboundLinks(String ownerId, String documentId);

  /**
   * 按修订号倒序分页读取指定归属活动文档的历史版本摘要。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param limit      单页条数上限（1..100）
   * @param cursor     可选游标（上次返回的 nextCursor）
   * @return 历史版本分页结果
   */
  VersionPageView versions(String ownerId, String documentId, int limit, String cursor);

  /**
   * 读取指定归属活动文档某一历史修订的元信息与可读 Markdown 摘要。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param revision   目标修订号（>= 1）
   * @return 历史修订详情摘要
   */
  VersionDetailView versionDetail(String ownerId, String documentId, long revision);

  /**
   * 列出指定归属活动文档手工关联的私有附件元数据。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @return 附件元数据列表
   */
  List<AttachmentView> listAttachments(String ownerId, String documentId);

  /**
   * 读取当前账号的个人导航状态（收藏列表与最近访问列表）。
   *
   * @param ownerId 可信账号标识
   * @return 收藏与最近访问快照
   */
  NavigationStateView navigationState(String ownerId);

  /**
   * 分页读取当前账号回收站中的文档摘要（只读，供恢复前查询修订号）。
   *
   * @param ownerId  可信账号标识
   * @param page     页码（从 1 开始）
   * @param pageSize 单页条数（1..100）
   * @return 回收站分页视图
   */
  TrashPageView listTrash(String ownerId, int page, int pageSize);

  /**
   * 移动归属活动文档到新的父节点与同级位置。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param parentId   新父文档标识，null 表示移动到根节点
   * @param position   目标同级位置（从 0 开始）
   * @return 移动后规范化的文档树节点列表
   */
  List<TreeNodeView> move(String ownerId, String documentId, String parentId, int position);

  /**
   * 为当前账号创建新的个人标签。
   *
   * @param ownerId 可信账号标识
   * @param name    标签名称
   * @return 创建后的标签视图
   */
  TagView createTag(String ownerId, String name);

  /**
   * 重命名当前账号的指定个人标签。
   *
   * @param ownerId 可信账号标识
   * @param tagId   标签标识
   * @param name    新标签名称
   * @return 重命名后的标签视图
   */
  TagView renameTag(String ownerId, String tagId, String name);

  /**
   * 全量替换指定归属活动文档的标签集合。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param tagIds     目标标签标识列表（最多 20 个且均须归属当前账号）
   * @return 替换后的文档标签列表
   */
  List<TagView> setDocumentTags(String ownerId, String documentId, List<String> tagIds);

  /**
   * 在指定归属活动文档的当前修订上标记手工检查点。
   *
   * @param ownerId      可信账号标识
   * @param documentId   文档标识
   * @param baseRevision 当前基准修订号（CAS）
   * @param summary      可选检查点说明
   * @return 标记后的历史条目摘要
   */
  VersionEntryView createCheckpoint(
      String ownerId, String documentId, long baseRevision, String summary);

  /**
   * 将归属活动文档恢复到指定历史修订的内容（通过 CAS 写入生成新修订，不改写既有历史）。
   *
   * @param ownerId      可信账号标识
   * @param documentId   文档标识
   * @param revision     目标历史修订号
   * @param baseRevision 当前文档基准修订号（CAS）
   * @return 恢复生成的新修订文档回执
   */
  DocumentMutationResult restoreVersion(
      String ownerId, String documentId, long revision, long baseRevision);

  /**
   * 设置或取消归属活动文档的收藏状态。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param favorite   true 表示收藏，false 表示取消收藏
   * @return 收藏状态变更回执
   */
  FavoriteStateView setFavorite(String ownerId, String documentId, boolean favorite);

  /**
   * 将归属活动文档软删除移入回收站（可逆，需提供 CAS 基准修订号）。
   *
   * @param ownerId      可信账号标识
   * @param documentId   文档标识
   * @param baseRevision 当前文档基准修订号（CAS）
   * @return 软删除后的文档回执
   */
  DocumentMutationResult trashDocument(String ownerId, String documentId, long baseRevision);

  /**
   * 将回收站中的归属文档恢复为活动文档（需提供回收站当前修订号作为 CAS 基准）。
   *
   * @param ownerId      可信账号标识
   * @param documentId   文档标识
   * @param baseRevision 回收站文档当前基准修订号（CAS）
   * @return 恢复后的文档回执
   */
  DocumentMutationResult restoreDocument(String ownerId, String documentId, long baseRevision);

  /**
   * 将当前账号拥有的私有附件手工关联到归属活动文档。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param assetId    附件标识
   * @return 已关联的附件元数据
   */
  AttachmentView attachAsset(String ownerId, String documentId, String assetId);

  /**
   * 解除归属活动文档与指定附件的手工关联（不删除原始附件字节或元数据）。
   *
   * @param ownerId    可信账号标识
   * @param documentId 文档标识
   * @param assetId    附件标识
   */
  void detachAsset(String ownerId, String documentId, String assetId);
}
