package com.donts.backend.knowledge.infrastructure.persistence.navigationstate;

import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import com.donts.backend.knowledge.domain.navigationstate.repository.NavigationStateRepository;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisNavigationStates implements NavigationStateRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "knowledge";

  /**
   * 活动归属查询与字段级写入的数据库映射。
   */
  private final NavigationStateMapper mapper;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public List<NavigationStateEntry> listActive(String ownerId, int limit) {
    return mapper.listActive(ownerId, limit);
  }

  @Override
  public boolean favorite(String ownerId, String documentId, Instant favoritedAt) {
    return mapper.favorite(ownerId, documentId, favoritedAt) == 1;
  }

  @Override
  public boolean visit(String ownerId, String documentId, Instant visitedAt) {
    return mapper.visit(ownerId, documentId, visitedAt) == 1;
  }
}
