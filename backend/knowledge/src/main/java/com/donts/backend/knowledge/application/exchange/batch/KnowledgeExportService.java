package com.donts.backend.knowledge.application.exchange.batch;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeApi.TagReference;
import com.donts.backend.knowledge.application.exchange.dto.ExportDocument;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.exchange.model.ExportPage;
import com.donts.backend.knowledge.domain.exchange.repository.ExportRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;

@Service
@ConditionalOnProperty(name = "backend.asset.enabled", havingValue = "true")
@RequiredArgsConstructor
public class KnowledgeExportService {
  /** 一批活动正文、标签与手工附件的读取入口。 */
  private final ExportRepository exports;

  /** 确定显式选择后代及相对层级的完整有界树。 */
  private final NavigationRepository navigation;

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public List<ExportDocument> read(String owner, List<String> ids, boolean descendants) {
    if (CollectionUtils.isEmpty(ids)
        || ids.size() > ExchangeLimits.ITEMS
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
      // DocumentTree 按层输出，遍历到子页面时父页面的选择已经确定。
      for (NavigationNode node : tree) {
        if (selected.contains(node.parentId())
            && selected.add(node.id())
            && selected.size() > ExchangeLimits.ITEMS) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
      }
    }
    // 2. 先校验完整选择，再批量读取。结果仍按树序输出，未选中的父页面不随包导出。
    Map<String, ExportPage> pages = exports.readOwned(owner, selected);
    if (!pages.keySet().equals(selected)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<ExportDocument> result = new ArrayList<>(selected.size());
    for (NavigationNode node : tree) {
      ExportPage page = pages.get(node.id());
      if (page == null) {
        continue;
      }
      Document document = page.document();
      List<TagReference> names =
          page.tags().stream().map(tag -> new TagReference(tag.id(), tag.name())).toList();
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
      ExportDocument exported =
          new ExportDocument(snapshot, parentId, node.position(), page.attachmentIds());
      result.add(exported);
    }
    return List.copyOf(result);
  }
}
