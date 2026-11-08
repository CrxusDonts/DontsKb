package com.donts.backend.knowledge.domain.trash.repository;

import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import java.util.List;
import java.util.Optional;

/**
 * 回收站状态与导航调整的存储边界，写入参与调用方事务。
 */
public interface TrashRepository {
  /**
   * 锁定当前账号，互斥页面树移动和回收站操作。
   */
  boolean lockOwner(String ownerId);

  /**
   * 按归属及期望状态读取；trashed 为 true 时只读回收站文档。
   */
  Optional<Document> loadOwned(String ownerId, String documentId, boolean trashed);

  /**
   * 只读取回收站摘要，按删除时间倒序、标识升序，限制返回数量。
   */
  List<TrashSummary> listOwned(String ownerId, int limit);

  /**
   * 当前账号回收站的准确总量。
   */
  long countOwned(String ownerId);

  /**
   * 当前账号回收站的有界页，和总量在同一读取快照使用。
   */
  List<TrashSummary> pageOwned(String ownerId, int pageSize, long offset);

  /**
   * 条件更新状态、修订与时间；restoring 为 true 时要求原状态已删除。
   */
  boolean transition(Document changed, long expectedRevision, boolean restoring);

  /**
   * 删除目标导航；detachChildren 为 true 时也清除直接孩子导航，使其成为隐式根。
   */
  void clearNavigation(String ownerId, String documentId, boolean detachChildren);
}
