package com.donts.backend.identity.api;

/**
 * 后台执行只保存不可逆会话引用；绝不持久化 Bearer。
 */
public interface ExecutionIdentity {
  SessionReference capture();

  boolean isActive(SessionReference reference);

  record SessionReference(String ownerId, String digest) {}
}
