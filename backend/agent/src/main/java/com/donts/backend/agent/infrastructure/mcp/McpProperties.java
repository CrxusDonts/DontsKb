package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties("backend.agent.mcp")
@Getter
@Setter
public class McpProperties {
  /**
   * 按部署标识登记的MCP连接配置，只允许服务端预配置端点。
   */
  private Map<String, Profile> profiles = new LinkedHashMap<>();

  /**
   * 按版本登记的服务端主密钥，属于敏感配置，不得输出。
   */
  private Map<String, String> masterKeys = new LinkedHashMap<>();

  /**
   * 新凭据默认使用的主密钥版本，缺省为v1。
   */
  private String keyVersion = "v1";

  /** OAuth registration and callback configuration. */
  private OAuth oauth = new OAuth();

  @Getter
  @Setter
  public static class OAuth {
    /** Publicly registered callback URL. */
    private String callbackUrl;

    /** Registered clients, indexed by deployment name and matched by issuer. */
    private Map<String, OAuthClient> clients = new LinkedHashMap<>();
  }

  @Getter
  @Setter
  public static class OAuthClient {
    /** Exact authorization server issuer. */
    private String issuer;

    /** Exact MCP resource URL this OAuth client may authorize (required for custom servers). */
    private String resource;

    /** Token authentication: none, client_secret_basic, or client_secret_post. */
    private String tokenAuthMethod;

    /** Registered OAuth client ID. */
    private String clientId;

    /** Secret for a confidential registered client. */
    private String clientSecret;

    /** Scopes configured for this registration. */
    private String scopes;
  }

  @Getter
  @Setter
  public static class WriteTool {
    /**
     * 远程写入的部署风险分类，缺省为content，不能自动授予执行权限。
     */
    private String risk = McpToolRisk.CONTENT.getCode();
  }

  @Getter
  @Setter
  public static class Profile {
    /**
     * 部署指定的完整MCP端点URL，不接受模型提供的任意URL。
     */
    private String url;

    /**
     * MCP传输协议，缺省为streamable-http，也支持显式配置的sse。
     */
    private String transport = McpTransport.STREAMABLE_HTTP.getCode();

    /**
     * 是否显式允许回环地址使用HTTP，缺省关闭。
     */
    private boolean allowLoopbackHttp;

    /**
     * 部署允许的只读工具集合；远端提示不能扩大该白名单。
     */
    private Set<String> readTools = new LinkedHashSet<>();

    /**
     * 部署对工具的风险标注，不具备授予只读权限的效力。
     */
    private Map<String, String> toolRisks = new LinkedHashMap<>();

    /**
     * 部署允许申请用户审批的远程写入契约。
     */
    private Map<String, WriteTool> writeTools = new LinkedHashMap<>();
  }
}
