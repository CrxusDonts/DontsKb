package com.donts.backend.agent.application.model.port;

/**
 * 版本化、owner绑定的凭据保护端口。
 */
public interface ModelCredentials {
  boolean available();

  String encrypt(String owner, String version, String plain);

  String decrypt(String owner, String version, String cipher);
}
