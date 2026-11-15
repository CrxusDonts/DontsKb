package com.donts.backend.agent.infrastructure.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceCredentials;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.agent.infrastructure.model.ModelSettingsProperties;
import java.util.Base64;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class ServiceCredentialCipher implements ToolServiceCredentials {
  /** 部署提供的版本化加密主密钥。 */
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
  public String encrypt(String owner, ToolServiceProvider provider, String version, String plain) {
    return cipher().encrypt(owner, "service:" + provider.getCode() + ":" + version, plain);
  }

  @Override
  public String decrypt(
      String owner, ToolServiceProvider provider, String version, String encrypted) {
    return cipher().decrypt(owner, "service:" + provider.getCode() + ":" + version, encrypted);
  }

  private McpCredentialCipher cipher() {
    return new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion());
  }
}
