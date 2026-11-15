package com.donts.backend.identity.application;

/**
 * 登录入口的共享限流边界。
 */
public interface LoginThrottle {
  void check(String username, String remoteAddress);
}
