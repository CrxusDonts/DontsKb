package com.donts.backend.agent.infrastructure.model;

import java.util.*;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 独立部署主密钥，不与模型凭据同库存放或对外输出。
 */
@Component
@ConfigurationProperties("backend.agent.model-settings")
@Getter
@Setter
public class ModelSettingsProperties {
  /**
   * 带版本的AES-256主密钥。
   */
  private Map<String, String> masterKeys = new LinkedHashMap<>();

  /**
   * 新密文版本，历史密钥仍供解密。
   */
  private String keyVersion = "v1";
}
