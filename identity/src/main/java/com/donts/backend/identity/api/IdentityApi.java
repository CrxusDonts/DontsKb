package com.donts.backend.identity.api;

import java.time.Instant;

public interface IdentityApi {
  LoginResult login(String username, String password, String remoteAddress);

  UserView currentUser();

  void logout();

  UserView initialize(String username, String password);

  /**
   * 可公开的账号信息。
   *
   * @param id       账号标识
   * @param username 用户名
   */
  record UserView(String id, String username) {}

  /**
   * 登录结果，令牌仅通过 HTTPS 响应传给调用方。
   *
   * @param token     不透明会话凭据
   * @param tokenType 提交凭据所需的认证方案
   * @param expiresAt 本次凭据过期时间
   * @param user      当前账号的公开信息
   */
  record LoginResult(String token, String tokenType, Instant expiresAt, UserView user) {
    @Override
    public String toString() {
      return "LoginResult[token=REDACTED, tokenType=" + tokenType + ", user=" + user + "]";
    }
  }
}
