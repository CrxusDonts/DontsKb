package com.donts.backend.identity.api;

/**
 * 跨业务模块按账号串行化的事务级咨询锁公开契约。
 */
public interface OwnerLockApi {
  /**
   * 在当前事务内按 {@code (scope, ownerId)} 获取 PostgreSQL 事务级咨询锁并核验账号存在。
   *
   * <p>通过事务级咨询锁替代对 {@code identity_accounts} 行加 {@code FOR UPDATE} 或 {@code FOR NO KEY UPDATE}
   * 锁，避免阻塞跨模块引用该账号外键的并发 {@code INSERT}。
   *
   * @param scope 业务锁作用域标识，非空且非空白
   * @param ownerId 账号主键标识，非空
   * @return 账号存在且已在当前事务内持有对应咨询锁时返回 {@code true}
   */
  boolean lockOwner(String scope, String ownerId);
}
