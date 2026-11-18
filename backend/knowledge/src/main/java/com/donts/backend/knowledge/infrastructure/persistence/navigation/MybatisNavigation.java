package com.donts.backend.knowledge.infrastructure.persistence.navigation;

import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisNavigation implements NavigationRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "knowledge";

  /**
   * 归属 SQL 与批量导航写入的 MyBatis 适配器。
   */
  private final NavigationMapper mapper;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    // 事务级咨询锁互斥同账号操作，不阻塞跨模块对账号外键的并发写入。
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public List<NavigationEntry> listOwned(String ownerId, int limit) {
    return mapper.listOwned(ownerId, limit);
  }

  @Override
  public void saveOwned(String ownerId, List<NavigationNode> nodes) {
    if (!nodes.isEmpty() && mapper.saveOwned(ownerId, nodes) != nodes.size()) {
      throw new IllegalStateException("导航位置未完整保存");
    }
  }
}
