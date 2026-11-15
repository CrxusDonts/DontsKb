package com.donts.backend.identity.interfaces.http.dto;

/**
 * 登录输入，密码不得通过自动生成的字符串表示泄漏。
 *
 * @param username 用户名
 * @param password 原始密码，仅用于本次校验
 */
public record LoginRequest(String username, String password) {
  @Override
  public String toString() {
    return "LoginRequest[username=" + username + ", password=REDACTED]";
  }
}
