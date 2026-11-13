package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.dto.ModelView;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties("backend.agent")
@Getter
@Setter
public class AgentModelProperties
    implements com.donts.backend.agent.application.model.port.ModelDefaults {
  /**
   * 是否启用真实模型绑定，缺省关闭。
   */
  private boolean enabled;

  /** 唯一受支持的服务协议。 */
  private static final String RESPONSES = "responses";

  public String getApiStyle() {
    return RESPONSES;
  }

  public void setApiStyle(String apiStyle) {
    if (!RESPONSES.equals(apiStyle)) {
      throw new IllegalArgumentException("Only Responses API is supported");
    }
  }

  /** 部署者按模型支持范围显式选择完成复核推理强度；缺省不发送，避免影响不支持此参数的模型。 */
  private String completionReasoningEffort;

  public void setCompletionReasoningEffort(String effort) {
    String normalized = effort == null || effort.isBlank() ? null : effort.strip();
    if (normalized != null
        && !java.util.Set.of("none", "minimal", "low", "medium", "high", "xhigh", "max")
            .contains(normalized)) {
      throw new IllegalArgumentException("Invalid BACKEND_AGENT_COMPLETION_REASONING_EFFORT");
    }
    completionReasoningEffort = normalized;
  }

  /**
   * 是否显式允许回环地址使用HTTP，缺省关闭。
   */
  private boolean allowLoopbackHttp;

  /**
   * 模型服务地址，未配置时模型不可用。
   */
  private String baseUrl = "";

  /**
   * 模型服务访问密钥，仅用于受控请求，不得输出。
   */
  private String apiKey = "";

  /**
   * 服务端固定的模型名称，未配置时模型不可用。
   */
  private String modelName = "";

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  public ModelView binding() {
    // 先固定地址与模型名的版本指纹，再验证部署开关、端点和凭据；未配置不阻止应用启动。
    String version =
        hash(
            baseUrl
                + "\n"
                + modelName
                + "\nresponses"
                + (completionReasoningEffort == null
                    ? ""
                    : "\ncompletion-reasoning:" + completionReasoningEffort));
    boolean valid = false;
    try {
      URI uri = URI.create(baseUrl);
      valid =
          ("https".equals(uri.getScheme())
                  || (allowLoopbackHttp
                      && "http".equals(uri.getScheme())
                      && ("127.0.0.1".equals(uri.getHost()) || "[::1]".equals(uri.getHost()))))
              && uri.getHost() != null
              && uri.getUserInfo() == null
              && uri.getQuery() == null
              && uri.getFragment() == null
              && !baseUrl.contains("\n");
    } catch (IllegalArgumentException ignored) {
      /* 未配置不影响应用启动。 */
    }
    return new ModelView(
        version,
        modelName,
        version,
        enabled && valid && !apiKey.isBlank() && !modelName.isBlank() && modelName.length() <= 200,
        RESPONSES);
  }

  @Override
  public boolean allowsLoopbackHttp() {
    return allowLoopbackHttp;
  }

  @Override
  public com.donts.backend.agent.application.model.dto.ModelSettingsView settings() {
    String endpoint = "";
    try {
      URI uri = URI.create(baseUrl);
      if (uri.getHost() != null
          && uri.getRawUserInfo() == null
          && uri.getRawQuery() == null
          && uri.getRawFragment() == null
          && !baseUrl.codePoints().anyMatch(Character::isISOControl)) {
        endpoint = baseUrl;
      }
    } catch (IllegalArgumentException ignored) {
      /* invalid deployment metadata is not exposed */
    }
    return com.donts.backend.agent.application.model.dto.ModelSettingsView.builder()
        .revision(0)
        .baseUrl(endpoint)
        .modelName(modelName)
        .enabled(enabled)
        .hasApiKey(!apiKey.isBlank())
        .source("deployment")
        .credentialStorageReady(false)
        .apiStyle(RESPONSES)
        .build();
  }
}
