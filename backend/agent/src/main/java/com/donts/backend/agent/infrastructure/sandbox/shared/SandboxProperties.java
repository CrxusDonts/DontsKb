package com.donts.backend.agent.infrastructure.sandbox.shared;

import java.util.Base64;
import lombok.Getter;
import lombok.Setter;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** 沙箱连接状态加密的部署秘密；业务凭据和模板属于账号设置。 */
@Getter
@Setter
@ToString(onlyExplicitlyIncluded = true)
@Component
@ConfigurationProperties(prefix = "backend.agent.sandbox")
public class SandboxProperties {
  /** 独立AES256状态加密密钥，不来自账号供应商设置。 */
  private String stateMasterKey = "";

  public boolean stateReady() {
    try {
      return stateMasterKey != null && Base64.getDecoder().decode(stateMasterKey).length == 32;
    } catch (IllegalArgumentException invalid) {
      return false;
    }
  }
}
