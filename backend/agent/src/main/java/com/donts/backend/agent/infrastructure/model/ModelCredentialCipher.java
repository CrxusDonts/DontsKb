package com.donts.backend.agent.infrastructure.model;

import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import java.util.Base64;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 复用已验证GCM原语，使用独立主密钥和model命名空间AAD。
 */
@Component
@RequiredArgsConstructor
public class ModelCredentialCipher implements ModelCredentials {
  /**
   * 不含默认密钥的部署配置。
   */
  private final ModelSettingsProperties properties;

  @Override
  public boolean available() {
    try {
      String key = properties.getMasterKeys().get(properties.getKeyVersion());
      return key != null
          && properties.getKeyVersion().matches("[a-zA-Z0-9_-]{1,20}")
          && Base64.getDecoder().decode(key).length == 32;
    } catch (IllegalArgumentException invalid) {
      return false;
    }
  }

  @Override
  public String encrypt(String owner, String version, String plain) {
    return cipher().encrypt(owner, "model:" + version, plain);
  }

  @Override
  public String decrypt(String owner, String version, String encrypted) {
    return cipher().decrypt(owner, "model:" + version, encrypted);
  }

  private McpCredentialCipher cipher() {
    return new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion());
  }
}
