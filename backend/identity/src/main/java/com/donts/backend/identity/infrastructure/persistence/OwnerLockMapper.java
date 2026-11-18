package com.donts.backend.identity.infrastructure.persistence;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 基于 PostgreSQL 事务级咨询锁的账号存在性与串行化检查映射。
 */
@Mapper
public interface OwnerLockMapper {
  @Select(
      """
      WITH locked AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtext(#{scope}), hashtext(#{ownerId}))
      )
      SELECT EXISTS (
        SELECT 1 FROM locked CROSS JOIN identity_accounts WHERE id = #{ownerId}
      )
      """)
  boolean lockOwner(@Param("scope") String scope, @Param("ownerId") String ownerId);
}
