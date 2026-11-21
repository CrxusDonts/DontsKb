package com.donts.backend.identity.api;

import java.time.Instant;
import java.util.Optional;

public interface IdentityApi {
  LoginResult login(String username, String password, String remoteAddress);

  UserView currentUser();

  void logout();

  UserView initialize(String username, String password);

  /**
   * 在当前会话剩余有效期低于滑动续期阈值时延长过期时间，返回新的失效时刻；未触发续期时返回空。
   */
  default Optional<Instant> renewCurrentSessionIfNeeded() {
    return Optional.empty();
  }

  /**
   * 可公开的账号信息。
   *
   * @param id       账号标识
   * @param username 用户名
   */
  record UserView(String id, String username) {}

  /**
   * 登录结果；令牌通过响应返回给调用方。
   *
   * @param token     不透明会话凭据
   * @param tokenType 提交凭据所需的认证方案
   * @param expiresAt 本次凭据过期时间
   * @param user      当前账号的公开信息
   */
  record LoginResult(String token, String tokenType, Instant expiresAt, UserView user) {
    /**
     * 业务接口统一使用的不透明 Bearer 认证方案标识。
     */
    public static final String BEARER_TOKEN_TYPE = "Bearer";

    /**
     * 使用默认 Bearer 认证方案构造登录凭据结果。
     *
     * @param token 不透明会话凭据
     * @param expiresAt 凭据失效时间
     * @param user 当前账号公开信息
     * @return 标准 Bearer 登录结果
     */
    public static LoginResult bearer(String token, Instant expiresAt, UserView user) {
      return new LoginResult(token, BEARER_TOKEN_TYPE, expiresAt, user);
    }

    @Override
    public String toString() {
      return "LoginResult[token=REDACTED, tokenType=" + tokenType + ", user=" + user + "]";
    }
  }
}
