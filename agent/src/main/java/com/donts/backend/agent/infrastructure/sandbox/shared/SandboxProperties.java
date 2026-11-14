package com.donts.backend.agent.infrastructure.sandbox.shared;

import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import java.util.*;
import lombok.Getter;
import lombok.Setter;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 仅Java子进程读取的通用沙箱配置，公开能力只返回缺项名称。
 */
@Getter
@Setter
@ToString(onlyExplicitlyIncluded = true)
@Component
@ConfigurationProperties(prefix = "backend.agent.sandbox")
public class SandboxProperties implements SandboxAvailability {
  /**
   * 默认关闭，授权不能隐式开启。
   */
  private boolean enabled;

  /**
   * 控制面凭据，不进入远端环境。
   */
  private String e2bApiKey = "";

  /**
   * 固定私有模板。
   */
  private String templateId = "";

  /**
   * 独立AES256主密钥，Base64编码。
   */
  private String stateMasterKey = "";

  @Override
  public boolean available() {
    return missing().isEmpty();
  }

  @Override
  public String templateId() {
    return templateId;
  }

  @Override
  public List<String> missing() {
    List<String> result = new ArrayList<>();
    if (!enabled) {
      result.add("enabled");
    }
    if (e2bApiKey == null || e2bApiKey.isBlank()) {
      result.add("e2bApiKey");
    }
    if (templateId == null || !templateId.matches("[a-zA-Z0-9_-]{1,100}")) {
      result.add("templateId");
    }
    try {
      if (stateMasterKey == null || Base64.getDecoder().decode(stateMasterKey).length != 32) {
        result.add("stateMasterKey");
      }
    } catch (IllegalArgumentException invalid) {
      result.add("stateMasterKey");
    }
    return List.copyOf(result);
  }
}
