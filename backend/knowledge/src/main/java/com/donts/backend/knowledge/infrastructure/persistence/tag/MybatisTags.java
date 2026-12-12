package com.donts.backend.knowledge.infrastructure.persistence.tag;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tag.repository.TagRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisTags implements TagRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "knowledge";

  /**
   * 真实标签 SQL 入口，不自行开启独立事务。
   */
  private final TagMapper mapper;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public List<Tag> listOwned(String ownerId, int limit) {
    return mapper.listOwned(ownerId, limit);
  }

  @Override
  public Optional<Tag> findOwned(String ownerId, String tagId) {
    return Optional.ofNullable(mapper.findOwned(ownerId, tagId));
  }

  @Override
  public Optional<Tag> findOwnedByName(String ownerId, String name) {
    return Optional.ofNullable(mapper.findOwnedByName(ownerId, name));
  }

  @Override
  public void insert(Tag tag) {
    try {
      mapper.insert(tag);
    } catch (DuplicateKeyException error) {
      BusinessException conflict = new BusinessException(ErrorCode.TAG_EXISTS);
      conflict.initCause(error);
      throw conflict;
    }
  }

  @Override
  public void rename(Tag tag) {
    try {
      if (mapper.rename(tag) != 1) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    } catch (DuplicateKeyException error) {
      BusinessException conflict = new BusinessException(ErrorCode.TAG_EXISTS);
      conflict.initCause(error);
      throw conflict;
    }
  }

  @Override
  @Transactional
  public void deleteOwned(String ownerId, String tagId) {
    mapper.deleteTagLinks(ownerId, tagId);
    if (mapper.deleteOwned(ownerId, tagId) != 1) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public List<Tag> listDocumentTags(String ownerId, String documentId) {
    return mapper.listDocumentTags(ownerId, documentId);
  }

  @Override
  public List<Tag> findOwnedByIds(String ownerId, List<String> tagIds) {
    return tagIds.isEmpty() ? List.of() : mapper.findOwnedByIds(ownerId, tagIds);
  }

  @Override
  @Transactional
  public void attachToNewDocuments(
      String ownerId, Map<String, List<String>> namesByDocument, Instant createdAt) {
    if (namesByDocument.isEmpty()) {
      return;
    }
    // 批次至多 100 页，每页 20 个标签。沿用 PostgreSQL 的 lower(name) 唯一索引判断同名。
    List<Tag> candidates =
        namesByDocument.values().stream()
            .flatMap(List::stream)
            .distinct()
            .map(name -> Tag.create(ownerId, name, createdAt))
            .toList();
    int expected = namesByDocument.values().stream().mapToInt(List::size).sum();
    mapper.insertMissing(candidates);
    if (mapper.insertImportedLinks(ownerId, namesByDocument) != expected) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Override
  public void replaceDocumentTags(String ownerId, String documentId, List<String> tagIds) {
    // 活动条件既用于读检查，也存在于实际关联删除/插入 SQL，避免确认无效文档的修改。
    if (!mapper.activeDocumentExists(ownerId, documentId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    mapper.deleteDocumentTags(ownerId, documentId);
    if (!tagIds.isEmpty()
        && mapper.insertDocumentTags(ownerId, documentId, tagIds) != tagIds.size()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public List<DocumentSummary> listDocuments(String ownerId, String tagId, int limit) {
    return mapper.listDocuments(ownerId, tagId, limit);
  }
}
