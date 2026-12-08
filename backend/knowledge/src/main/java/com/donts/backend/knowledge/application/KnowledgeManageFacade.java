package com.donts.backend.knowledge.application;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import com.donts.backend.knowledge.api.dto.AttachmentView;
import com.donts.backend.knowledge.api.dto.BacklinkView;
import com.donts.backend.knowledge.api.dto.DocumentMutationResult;
import com.donts.backend.knowledge.api.dto.FavoriteStateView;
import com.donts.backend.knowledge.api.dto.NavigationItemView;
import com.donts.backend.knowledge.api.dto.NavigationStateView;
import com.donts.backend.knowledge.api.dto.OutboundLinkView;
import com.donts.backend.knowledge.api.dto.TagView;
import com.donts.backend.knowledge.api.dto.TrashPageView;
import com.donts.backend.knowledge.api.dto.TrashedDocumentView;
import com.donts.backend.knowledge.api.dto.TreeNodeView;
import com.donts.backend.knowledge.api.dto.VersionDetailView;
import com.donts.backend.knowledge.api.dto.VersionEntryView;
import com.donts.backend.knowledge.api.dto.VersionPageView;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.application.history.HistoryPage;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.application.navigation.NavigationService;
import com.donts.backend.knowledge.application.navigationstate.NavigationStateService;
import com.donts.backend.knowledge.application.reference.ReferenceService;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.application.trash.TrashService;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationItem;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 知识库跨模块管理公共契约实现，统一复用既有知识应用服务，不暴露物理永久删除或清空回收站能力。
 */
@Service
@RequiredArgsConstructor
public class KnowledgeManageFacade implements KnowledgeManageApi {
  /**
   * 页面树读取与移动服务。
   */
  private final NavigationService navigation;

  /**
   * 收藏与最近访问导航服务。
   */
  private final NavigationStateService navigationState;

  /**
   * 个人标签与文档标签关联服务。
   */
  private final TagService tags;

  /**
   * 双向引用只读查询服务。
   */
  private final ReferenceService references;

  /**
   * 不可变版本历史、检查点与恢复服务。
   */
  private final HistoryService history;

  /**
   * 文档软删除与恢复服务。
   */
  private final TrashService trash;

  /**
   * 正文离线 Markdown 渲染器，用于版本详情可读摘要。
   */
  private final MarkdownCodec markdown;

  /**
   * 可选文档手工附件服务；未启用附件子系统时返回 DEPENDENCY_UNAVAILABLE。
   */
  private final ObjectProvider<DocumentAttachmentService> attachments;

  @Override
  public List<TreeNodeView> tree(String ownerId) {
    String owner = requireOwner(ownerId);
    return toTreeNodes(navigation.list(owner));
  }

  @Override
  public List<TagView> listTags(String ownerId, int limit) {
    String owner = requireOwner(ownerId);
    return toTags(tags.list(owner, limit));
  }

  @Override
  public List<TagView> documentTags(String ownerId, String documentId) {
    String owner = requireOwner(ownerId);
    return toTags(tags.listDocumentTags(owner, documentId));
  }

  @Override
  public List<BacklinkView> backlinks(String ownerId, String documentId, int limit) {
    String owner = requireOwner(ownerId);
    return references.backlinks(owner, documentId, limit).stream()
        .map(KnowledgeManageFacade::toBacklink)
        .toList();
  }

  @Override
  public List<OutboundLinkView> outboundLinks(String ownerId, String documentId) {
    String owner = requireOwner(ownerId);
    return references.outbound(owner, documentId).stream()
        .map(KnowledgeManageFacade::toOutboundLink)
        .toList();
  }

  @Override
  public VersionPageView versions(String ownerId, String documentId, int limit, String cursor) {
    String owner = requireOwner(ownerId);
    HistoryPage page = history.page(owner, documentId, limit, cursor);
    List<VersionEntryView> items =
        page.items().stream().map(KnowledgeManageFacade::toVersionEntry).toList();
    return new VersionPageView(items, page.nextCursor());
  }

  @Override
  public VersionDetailView versionDetail(String ownerId, String documentId, long revision) {
    String owner = requireOwner(ownerId);
    DocumentVersion version = history.get(owner, documentId, revision);
    DocumentContent content = version.content();
    int blockCount = content.editor().children().size();
    String plainText = content.plainText();
    MarkdownExportResult rendered = markdown.render(content);
    return VersionDetailView.builder()
        .documentId(version.documentId())
        .revision(version.revision())
        .title(version.title())
        .savedAt(version.savedAt())
        .contentSchemaVersion(content.schemaVersion())
        .blockCount(blockCount)
        .plainTextLength(plainText == null ? 0 : plainText.length())
        .markdown(rendered.markdown())
        .build();
  }

  @Override
  public List<AttachmentView> listAttachments(String ownerId, String documentId) {
    String owner = requireOwner(ownerId);
    return requireAttachments().list(owner, documentId).stream()
        .map(KnowledgeManageFacade::toAttachment)
        .toList();
  }

  @Override
  public NavigationStateView navigationState(String ownerId) {
    String owner = requireOwner(ownerId);
    NavigationSnapshot snapshot = navigationState.list(owner);
    List<NavigationItemView> favorites =
        snapshot.favorites().stream().map(KnowledgeManageFacade::toNavigationItem).toList();
    List<NavigationItemView> recent =
        snapshot.recent().stream().map(KnowledgeManageFacade::toNavigationItem).toList();
    return new NavigationStateView(favorites, recent);
  }

  @Override
  public TrashPageView listTrash(String ownerId, int page, int pageSize) {
    String owner = requireOwner(ownerId);
    PageResult<TrashSummary> result = trash.page(owner, page, pageSize);
    List<TrashedDocumentView> items =
        result.items().stream()
            .map(
                item ->
                    new TrashedDocumentView(
                        item.id(), item.title(), item.revision(), item.trashedAt()))
            .toList();
    return new TrashPageView(items, result.total(), result.page(), result.pageSize());
  }

  @Override
  public List<TreeNodeView> move(String ownerId, String documentId, String parentId, int position) {
    String owner = requireOwner(ownerId);
    return toTreeNodes(navigation.move(owner, documentId, parentId, position));
  }

  @Override
  public TagView createTag(String ownerId, String name) {
    String owner = requireOwner(ownerId);
    return toTag(tags.create(owner, name));
  }

  @Override
  public TagView renameTag(String ownerId, String tagId, String name) {
    String owner = requireOwner(ownerId);
    return toTag(tags.rename(owner, tagId, name));
  }

  @Override
  public List<TagView> setDocumentTags(String ownerId, String documentId, List<String> tagIds) {
    String owner = requireOwner(ownerId);
    return toTags(tags.replaceDocumentTags(owner, documentId, tagIds));
  }

  @Override
  public VersionEntryView createCheckpoint(
      String ownerId, String documentId, long baseRevision, String summary) {
    String owner = requireOwner(ownerId);
    return toVersionEntry(history.checkpoint(owner, documentId, baseRevision, summary));
  }

  @Override
  public DocumentMutationResult restoreVersion(
      String ownerId, String documentId, long revision, long baseRevision) {
    String owner = requireOwner(ownerId);
    return toMutationResult(history.restore(owner, documentId, revision, baseRevision));
  }

  @Override
  public FavoriteStateView setFavorite(String ownerId, String documentId, boolean favorite) {
    String owner = requireOwner(ownerId);
    navigationState.favorite(owner, documentId, favorite);
    return new FavoriteStateView(documentId, favorite);
  }

  @Override
  public DocumentMutationResult trashDocument(
      String ownerId, String documentId, long baseRevision) {
    String owner = requireOwner(ownerId);
    return toMutationResult(trash.trash(owner, documentId, baseRevision));
  }

  @Override
  public DocumentMutationResult restoreDocument(
      String ownerId, String documentId, long baseRevision) {
    String owner = requireOwner(ownerId);
    return toMutationResult(trash.restore(owner, documentId, baseRevision));
  }

  @Override
  public AttachmentView attachAsset(String ownerId, String documentId, String assetId) {
    String owner = requireOwner(ownerId);
    return toAttachment(requireAttachments().bind(owner, documentId, assetId));
  }

  @Override
  public void detachAsset(String ownerId, String documentId, String assetId) {
    String owner = requireOwner(ownerId);
    requireAttachments().unbind(owner, documentId, assetId);
  }

  private DocumentAttachmentService requireAttachments() {
    DocumentAttachmentService service = attachments.getIfAvailable();
    if (service == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return service;
  }

  private static String requireOwner(String ownerId) {
    if (StringUtils.isBlank(ownerId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ownerId;
  }

  private static List<TreeNodeView> toTreeNodes(List<NavigationNode> nodes) {
    return nodes.stream()
        .map(node -> new TreeNodeView(node.id(), node.title(), node.parentId(), node.position()))
        .toList();
  }

  private static List<TagView> toTags(List<Tag> items) {
    return items.stream().map(KnowledgeManageFacade::toTag).toList();
  }

  private static TagView toTag(Tag tag) {
    return new TagView(tag.id(), tag.name(), tag.createdAt());
  }

  private static BacklinkView toBacklink(Backlink backlink) {
    return new BacklinkView(
        backlink.sourceDocumentId(),
        backlink.sourceTitle(),
        backlink.sourceExcerpt(),
        backlink.sourceBlockId(),
        backlink.targetBlockId());
  }

  private static OutboundLinkView toOutboundLink(DocumentLink link) {
    return new OutboundLinkView(
        link.sourceBlockId(), link.targetDocumentId(), link.targetBlockId(), link.sourceExcerpt());
  }

  private static VersionEntryView toVersionEntry(HistoryEntry entry) {
    return VersionEntryView.builder()
        .revision(entry.revision())
        .title(entry.title())
        .savedAt(entry.savedAt())
        .contentSchemaVersion(entry.contentSchemaVersion())
        .checkpointedAt(entry.checkpointedAt())
        .summary(entry.summary())
        .build();
  }

  private static AttachmentView toAttachment(AssetView asset) {
    return AttachmentView.builder()
        .id(asset.id())
        .fileName(asset.fileName())
        .contentType(asset.contentType())
        .size(asset.size())
        .sha256(asset.sha256())
        .createdAt(asset.createdAt())
        .build();
  }

  private static NavigationItemView toNavigationItem(NavigationItem item) {
    return NavigationItemView.builder()
        .id(item.id())
        .title(item.title())
        .revision(item.revision())
        .updatedAt(item.updatedAt())
        .parentId(item.parentId())
        .position(item.position())
        .visitedAt(item.visitedAt())
        .build();
  }

  private static DocumentMutationResult toMutationResult(Document document) {
    return new DocumentMutationResult(
        document.id(), document.title(), document.revision(), document.updatedAt());
  }
}
