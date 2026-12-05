package com.donts.backend.identity.infrastructure.persistence;

import com.donts.backend.identity.api.OwnerLockApi;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;

/**
 * 使用 PostgreSQL {@code pg_advisory_xact_lock} 实现跨模块无行锁的按账号串行化校验。
 */
@Repository
@RequiredArgsConstructor
public class PostgresOwnerLocks implements OwnerLockApi {
  /**
   * 执行事务级咨询锁与账号存在性校验的数据库映射。
   */
  private final OwnerLockMapper mapper;

  @Override
  public boolean lockOwner(String scope, String ownerId) {
    if (StringUtils.isBlank(scope) || ownerId == null) {
      throw new IllegalArgumentException("scope与ownerId不能为空");
    }
    return mapper.lockOwner(scope, ownerId);
  }
}
