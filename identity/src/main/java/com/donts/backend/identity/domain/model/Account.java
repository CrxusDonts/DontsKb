package com.donts.backend.identity.domain.model;

/**
 * 认证需要的账号快照。
 *
 * @param id           服务端生成的账号标识
 * @param username     归一化后的唯一用户名
 * @param passwordHash BCrypt 密码摘要，禁止输出至日志或响应
 */
public record Account(String id, String username, String passwordHash) {
  @Override
  public String toString() {
    return "Account[id=" + id + ", username=" + username + ", passwordHash=REDACTED]";
  }
}
