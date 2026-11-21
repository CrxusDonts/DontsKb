package com.donts.backend.knowledge.application.tag;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tag.repository.TagRepository;
import java.time.Clock;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class TagService {
  /**
   * 保存标签及其文档关联，按账号限定归属并参与调用方事务。
   */
  private final TagRepository tags;

  /**
   * 既有文档用例，统一排除他人和回收站中的文档。
   */
  private final DocumentService documents;

  /**
   * 标签创建时间的服务端业务时钟。
   */
  private final Clock clock;

  public Tag get(String ownerId, String tagId) {
    return tags.findOwned(ownerId, tagId)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public Tag getByName(String ownerId, String name) {
    String normalized = Tag.normalizeName(name);
    return tags.findOwnedByName(ownerId, normalized)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public List<Tag> list(String ownerId, int limit) {
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return tags.listOwned(ownerId, limit);
  }

  @Transactional
  public Tag create(String ownerId, String name) {
    // 与批量导入的同名查找/创建互斥；数据库唯一索引仍是最终边界。
    Tag tag = Tag.create(ownerId, name, clock.instant());
    if (!tags.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    tags.insert(tag);
    return tag;
  }

  @Transactional
  public Tag rename(String ownerId, String tagId, String name) {
    // 1. 与关联替换、删除及文档回收站操作使用同一账号锁，先锁后读。
    if (!tags.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Tag current =
        tags.findOwned(ownerId, tagId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));

    // 2. 保留标签身份和创建时间，数据库保证忽略大小写的名称唯一性。
    Tag changed = current.rename(name);
    tags.rename(changed);
    return changed;
  }

  @Transactional
  public void delete(String ownerId, String tagId) {
    // 先持有账号锁并验证归属；标签删除的外键级联仅移除关联，不删除文档。
    if (!tags.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    tags.findOwned(ownerId, tagId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    tags.deleteOwned(ownerId, tagId);
  }

  public List<Tag> listDocumentTags(String ownerId, String documentId) {
    // 文档用例先拒绝外归属和已回收文档，关联查询继续限定 owner 和活动状态。
    documents.requireActiveOwned(ownerId, documentId);
    return tags.listDocumentTags(ownerId, documentId);
  }

  @Transactional
  public List<Tag> replaceDocumentTags(String ownerId, String documentId, List<String> tagIds) {
    // 1. 与标签删除和文档软删串行，读取可信归属的活动文档后再处理输入。
    if (!tags.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    documents.requireActiveOwned(ownerId, documentId);
    if (tagIds == null || tagIds.size() > 20) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Set<String> uniqueIds = new HashSet<>();
    for (String tagId : tagIds) {
      if (tagId == null
          || tagId.isBlank()
          || !uniqueIds.add(tagId)
          || tagId
              .codePoints()
              .anyMatch(
                  codePoint ->
                      Character.isISOControl(codePoint)
                          || (codePoint >= Character.MIN_SURROGATE
                              && codePoint <= Character.MAX_SURROGATE))) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    List<String> requested = List.copyOf(tagIds);

    // 2. 任一标签缺失或外归属时整次拒绝，不能静默筛选后保存部分集合。
    List<Tag> selected = requested.isEmpty() ? List.of() : tags.findOwnedByIds(ownerId, requested);
    if (selected.size() != requested.size()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 3. 删除旧关联与插入新集合共用事务；持久化再次校验活动文档和全部标签。
    tags.replaceDocumentTags(ownerId, documentId, requested);
    return selected;
  }

  public List<DocumentSummary> listDocuments(String ownerId, String tagId, int limit) {
    tags.findOwned(ownerId, tagId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return tags.listDocuments(ownerId, tagId, limit);
  }
}
