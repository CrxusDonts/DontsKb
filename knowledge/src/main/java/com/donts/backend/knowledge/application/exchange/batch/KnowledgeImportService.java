package com.donts.backend.knowledge.application.exchange.batch;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeApi.ImportDocument;
import com.donts.backend.knowledge.api.KnowledgeApi.TagReference;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tag.repository.TagRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 整批导入复用领域正文与同一仓储投影，不通过创建空页后二次保存冒充原子创建。
 */
@Service
@RequiredArgsConstructor
public class KnowledgeImportService {
  /**
   * 正文、不可变历史、块/链接/资源投影的既有事务存储。
   */
  private final DocumentRepository documents;

  /**
   * 同账号修改互斥锁与整树批量存储。
   */
  private final NavigationRepository navigation;

  /**
   * 标签命名唯一性与关联存储。
   */
  private final TagRepository tags;

  /**
   * 确认时重新校验所有真实资源归属与用途。
   */
  private final DocumentAssetValidator assets;

  /**
   * 整批创建共享服务端时钟。
   */
  private final Clock clock;

  /**
   * 同事务恢复手工附件，模块关闭时只有真正引用附件的导入才要求它。
   */
  private final ObjectProvider<DocumentAttachmentService> attachments;

  @Transactional
  public List<DocumentSnapshot> create(String owner, List<ImportDocument> input) {
    if (input == null || input.isEmpty() || input.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!navigation.lockOwner(owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 1. 原有批次、正文资源和整树预检都在首次写入前完成。
    DocumentTree current =
        new DocumentTree(navigation.listOwned(owner, DocumentTree.MAX_DOCUMENTS + 1));
    List<NavigationNode> existing = current.nodes();
    if (existing.size() + input.size() > DocumentTree.MAX_DOCUMENTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PreparedBatch batch = prepareBatch(owner, input);
    List<NavigationNode> finalTree = planNavigation(input, existing, batch.documents());

    // 2. 历史与当前索引仍使用既有仓储，在完整事务内按原顺序持久化。
    for (Document document : batch.documents().values()) {
      documents.insert(document);
      documents.appendVersion(document);
    }
    navigation.saveOwned(owner, finalTree);
    restoreManualAttachments(owner, input);
    return associateTagsAndSnapshots(owner, input, batch);
  }

  private PreparedBatch prepareBatch(String owner, List<ImportDocument> input) {
    Map<String, Document> prepared = new LinkedHashMap<>();
    Map<String, List<String>> normalizedTags = new HashMap<>();
    Map<String, Set<Integer>> positions = new HashMap<>();
    for (ImportDocument item : input) {
      if (item == null
          || item.content() == null
          || item.tags() == null
          || item.tags().size() > 20
          || item.attachmentIds().size() > 100
          || new HashSet<>(item.attachmentIds()).size() != item.attachmentIds().size()
          || item.position() < 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      Document document =
          Document.createWithId(item.id(), owner, item.title(), item.content(), clock.instant());
      if (prepared.putIfAbsent(item.id(), document) != null
          || documents.findOwned(owner, item.id()).isPresent()) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      normalizedTags.put(item.id(), normalizeTags(item.tags()));
      if (!positions
          .computeIfAbsent(item.parentId(), ignored -> new HashSet<>())
          .add(item.position())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      assets.validateOwned(owner, item.content());
    }
    for (Set<Integer> group : positions.values()) {
      for (int position = 0; position < group.size(); position++) {
        if (!group.contains(position)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      }
    }
    return new PreparedBatch(prepared, normalizedTags);
  }

  private static List<String> normalizeTags(List<String> tags) {
    List<String> names = new ArrayList<>();
    Set<String> uniqueNames = new HashSet<>();
    for (String name : tags) {
      String normalized = Tag.normalizeName(name);
      if (!uniqueNames.add(normalized.toLowerCase(Locale.ROOT))) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      names.add(normalized);
    }
    return names;
  }

  private static List<NavigationNode> planNavigation(
      List<ImportDocument> input, List<NavigationNode> existing, Map<String, Document> prepared) {
    List<NavigationEntry> combined = new ArrayList<>();
    for (NavigationNode node : existing) {
      combined.add(new NavigationEntry(node.id(), node.title(), node.parentId(), node.position()));
    }
    int roots = (int) existing.stream().filter(node -> node.parentId() == null).count();
    for (ImportDocument item : input) {
      if (item.parentId() != null && !prepared.containsKey(item.parentId())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      combined.add(
          new NavigationEntry(
              item.id(),
              prepared.get(item.id()).title(),
              item.parentId(),
              item.position() + (item.parentId() == null ? roots : 0)));
    }
    return new DocumentTree(combined).nodes();
  }

  private void restoreManualAttachments(String owner, List<ImportDocument> input) {
    // 新页面先入库，附件用例才能校验其实际归属；失败仍由外层事务整批回滚。
    Map<String, List<String>> manual = new LinkedHashMap<>();
    for (ImportDocument item : input) {
      if (!item.attachmentIds().isEmpty()) {
        manual.put(item.id(), item.attachmentIds());
      }
    }
    if (!manual.isEmpty()) {
      DocumentAttachmentService service = attachments.getIfAvailable();
      if (service == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      service.bindBatch(owner, manual);
    }
  }

  private List<DocumentSnapshot> associateTagsAndSnapshots(
      String owner, List<ImportDocument> input, PreparedBatch batch) {
    // 3. owner锁同时覆盖普通标签创建；同名复用，不覆盖既有标签身份。
    Map<String, Tag> knownTags = new HashMap<>();
    List<DocumentSnapshot> result = new ArrayList<>();
    for (ImportDocument item : input) {
      List<TagReference> selected = new ArrayList<>();
      List<String> ids = new ArrayList<>();
      for (String name : batch.normalizedTags().get(item.id())) {
        String key = name.toLowerCase(Locale.ROOT);
        Tag tag = knownTags.get(key);
        if (tag == null) {
          tag = tags.findOwnedByName(owner, name).orElse(null);
          if (tag == null) {
            tag = Tag.create(owner, name, clock.instant());
            tags.insert(tag);
          }
          knownTags.put(key, tag);
        }
        ids.add(tag.id());
        selected.add(new TagReference(tag.id(), tag.name()));
      }
      if (!ids.isEmpty()) {
        tags.replaceDocumentTags(owner, item.id(), ids);
      }
      Document document = batch.documents().get(item.id());
      result.add(
          new DocumentSnapshot(
              document.id(),
              document.title(),
              document.content(),
              document.revision(),
              document.updatedAt(),
              selected));
    }
    return List.copyOf(result);
  }

  /**
   * 本次批次的已校验页面与标签，用于后续整树规划和原子持久化。
   *
   * @param documents 按输入顺序登记的新页面
   * @param normalizedTags 按页面标识登记的规范化标签名
   */
  private record PreparedBatch(
      Map<String, Document> documents, Map<String, List<String>> normalizedTags) {}
}
