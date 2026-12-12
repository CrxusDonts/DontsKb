package com.donts.backend.knowledge.domain.tree.repository;

import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import java.util.List;

public interface NavigationRepository {
  /**
   * 在当前事务内互斥锁定账号导航修改，返回 false 表示账号不存在。
   */
  boolean lockOwner(String ownerId);

  /**
   * 读取有明确上限的归属文档及导航快照，按文档创建时间、标识排序。
   */
  List<NavigationEntry> listOwned(String ownerId, int limit);

  /**
   * 在账号锁与同一事务内批量保存发生变化的导航位置，不修改正文或历史。
   */
  void saveOwned(String ownerId, List<NavigationNode> nodes);
}
