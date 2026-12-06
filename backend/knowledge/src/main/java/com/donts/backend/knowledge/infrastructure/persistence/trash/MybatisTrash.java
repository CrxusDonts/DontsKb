package com.donts.backend.knowledge.infrastructure.persistence.trash;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.domain.trash.repository.TrashRepository;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisTrash implements TrashRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "knowledge";

  /**
   * 带归属与状态条件的 SQL 映射入口。
   */
  private final TrashMapper mapper;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public Optional<Document> loadOwned(String ownerId, String documentId, boolean trashed) {
    TrashRow row = mapper.loadOwned(ownerId, documentId, trashed);
    if (row == null) {
      return Optional.empty();
    }
    DocumentContent content = JsonUtils.fromJson(row.contentJson(), DocumentContent.class);
    Document document =
        new Document(
            row.id(),
            row.ownerId(),
            row.title(),
            content,
            row.revision(),
            row.createdAt(),
            row.updatedAt());
    return Optional.of(document);
  }

  @Override
  public List<TrashSummary> listOwned(String ownerId, int limit) {
    return mapper.listOwned(ownerId, limit);
  }

  @Override
  public long countOwned(String ownerId) {
    return mapper.countOwned(ownerId);
  }

  @Override
  public List<TrashSummary> pageOwned(String ownerId, int pageSize, long offset) {
    return mapper.pageOwned(ownerId, pageSize, offset);
  }

  @Override
  public boolean transition(Document changed, long expectedRevision, boolean restoring) {
    return mapper.transition(changed, expectedRevision, restoring) == 1;
  }

  @Override
  public void clearNavigation(String ownerId, String documentId, boolean detachChildren) {
    // 先清理无收藏/访问状态的目录行，其余保留收藏与访问时刻并清除树定位与父子关系。
    mapper.deleteEmptyNavigation(ownerId, documentId, detachChildren);
    mapper.clearNavigation(ownerId, documentId, detachChildren);
  }
}
