package com.donts.backend.knowledge.application.exchange.batch;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeApi.TagReference;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.dto.ExportDocument;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;

@Service
@RequiredArgsConstructor
public class KnowledgeExportService {
  /**
   * 活动归属文档与完整正文入口。
   */
  private final DocumentService documents;

  /**
   * 当前标签的同一数据库快照。
   */
  private final TagService tags;

  /**
   * 确定显式选择后代及相对层级的完整有界树。
   */
  private final NavigationRepository navigation;

  /**
   * 可选附件能力的内部公开读取用例，避免导出丢失手工附件列表。
   */
  private final ObjectProvider<DocumentAttachmentService> attachments;

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public List<ExportDocument> read(String owner, List<String> ids, boolean descendants) {
    if (CollectionUtils.isEmpty(ids)
        || ids.size() > 100
        || ids.stream().anyMatch(StringUtils::isBlank)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 1. 读取完整活动归属树，不在截断的集合上推断后代。
    List<NavigationEntry> entries = navigation.listOwned(owner, DocumentTree.MAX_DOCUMENTS + 1);
    DocumentTree documentTree = new DocumentTree(entries);
    List<NavigationNode> tree = documentTree.nodes();
    Set<String> available = new HashSet<>();
    for (NavigationNode node : tree) {
      available.add(node.id());
    }
    Set<String> selected = new HashSet<>(ids);
    if (!available.containsAll(selected)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (descendants) {
      boolean changed = true;
      while (changed) {
        changed = false;
        for (NavigationNode node : tree) {
          if (selected.contains(node.parentId()) && selected.add(node.id())) {
            changed = true;
          }
        }
        if (selected.size() > 100) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
      }
    }
    // 2. REPEATABLE_READ覆盖树、正文和标签；选择外的父节点显式转为根。
    List<ExportDocument> result = new ArrayList<>();
    for (NavigationNode node : tree) {
      if (!selected.contains(node.id())) {
        continue;
      }
      Document document = documents.get(owner, node.id());
      List<Tag> documentTags = tags.listDocumentTags(owner, node.id());
      List<TagReference> names =
          documentTags.stream().map(tag -> new TagReference(tag.id(), tag.name())).toList();
      DocumentSnapshot snapshot =
          DocumentSnapshot.builder()
              .id(document.id())
              .title(document.title())
              .content(document.content())
              .revision(document.revision())
              .updatedAt(document.updatedAt())
              .tags(names)
              .build();
      String parentId = selected.contains(node.parentId()) ? node.parentId() : null;
      List<String> attachmentIds = attachmentService().listIds(owner, document.id());
      ExportDocument exported =
          new ExportDocument(snapshot, parentId, node.position(), attachmentIds);
      result.add(exported);
    }
    return List.copyOf(result);
  }

  private DocumentAttachmentService attachmentService() {
    DocumentAttachmentService service = attachments.getIfAvailable();
    if (service == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return service;
  }
}
