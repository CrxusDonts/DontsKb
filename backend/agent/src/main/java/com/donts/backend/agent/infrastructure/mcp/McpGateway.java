package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.oauth.McpOAuthAuthorization;
import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.agent.infrastructure.mcp.transport.ExplicitCatalogMcpTransport;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.agent.infrastructure.skill.AgentSkillProperties;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.modelcontextprotocol.client.McpAsyncClient;
import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.McpClient.AsyncSpec;
import io.modelcontextprotocol.client.transport.HttpClientSseClientTransport;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.spec.McpClientTransport;
import io.modelcontextprotocol.spec.McpSchema.ClientCapabilities;
import io.modelcontextprotocol.spec.McpSchema.Implementation;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;
import java.util.function.IntConsumer;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

@Component
public class McpGateway {

  /**
   * 本模块的服务端配置，模型和工具不能改写。
   */
  private final McpProperties properties;

  /**
   * 目录探测、部署ACL和写入契约检查。
   */
  private final CatalogProbes probes;

  /**
   * 正式操作、核实及只读工具调用。
   */
  private final ActionExecutor actions;

  /**
   * SDK传输构建阶段的请求头凭据解密。
   */
  private final CredentialCodec credentials;

  /**
   * 可选按账号解析 Cloudflare 出站代理配置。
   */
  private final OutboundProxyResolver proxyResolver;

  /**
   * 是否允许测试环境的本机回环出站代理。
   */
  private final boolean allowProxyLoopback;

  /** Renews expired OAuth credentials outside all persistence lease checks. */
  private final McpOAuthAuthorization oauth;

  public McpGateway(McpProperties properties) {
    this(properties, null, false);
  }

  @Autowired
  public McpGateway(
      McpProperties properties,
      ObjectProvider<OutboundProxyResolver> proxyResolverProvider,
      ObjectProvider<AgentSkillProperties> skillPropertiesProvider,
      McpOAuthAuthorization oauth) {
    this(
        properties,
        proxyResolverProvider == null ? null : proxyResolverProvider.getIfAvailable(),
        skillPropertiesProvider != null
            && skillPropertiesProvider.getIfAvailable() != null
            && skillPropertiesProvider.getIfAvailable().isAllowLoopbackHttp(),
        oauth);
  }

  McpGateway(
      McpProperties properties, OutboundProxyResolver proxyResolver, boolean allowProxyLoopback) {
    this(properties, proxyResolver, allowProxyLoopback, null);
  }

  private McpGateway(
      McpProperties properties,
      OutboundProxyResolver proxyResolver,
      boolean allowProxyLoopback,
      McpOAuthAuthorization oauth) {
    this.oauth = oauth;
    this.properties = properties;
    this.probes = new CatalogProbes(this);
    this.actions = new ActionExecutor(this);
    this.credentials = new CredentialCodec(properties);
    this.proxyResolver = proxyResolver;
    this.allowProxyLoopback = allowProxyLoopback;
  }

  /** Stable GitHub profile identifier. */
  public static final String GITHUB = "github";

  /** Stable custom remote profile identifier. */
  public static final String CUSTOM = "custom";

  /** Official GitHub MCP endpoint. */
  public static final String GITHUB_ENDPOINT = "https://api.githubcopilot.com/mcp/";

  public Profile profile(McpConnectionData connection) {
    if (CUSTOM.equals(connection.profile())) {
      Profile result = new Profile();
      result.setUrl(customEndpoint(connection.endpoint()));
      return result;
    }
    Profile configured = profile(connection.profile());
    if (connection.endpoint() != null && !connection.endpoint().equals(configured.getUrl())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return configured;
  }

  public static String customEndpoint(String endpoint) {
    URI parsed = McpEndpointPolicy.validateTargetWithoutDns(endpoint, false);
    if (parsed.getRawPath() == null || parsed.getRawPath().isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return parsed.toASCIIString();
  }

  public McpProperties.Profile profile(String id) {
    if (GITHUB.equals(id)) {
      Profile github = new Profile();
      github.setUrl(GITHUB_ENDPOINT);
      return github;
    }
    Profile p = properties.getProfiles().get(id);
    if (p == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    URI parsed = McpEndpointPolicy.parse(p.getUrl(), p.isAllowLoopbackHttp());
    if (parsed.getRawPath() == null || parsed.getRawPath().isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return p;
  }

  McpClientWrapper open(McpConnectionData connection, Runnable authorize) {
    return open(connection, authorize, body -> {});
  }

  McpClientWrapper open(
      McpConnectionData connection, Runnable authorize, Consumer<byte[]> dispatch) {
    return open(connection, authorize, dispatch, code -> {});
  }

  McpClientWrapper open(
      McpConnectionData connection,
      Runnable authorize,
      Consumer<byte[]> dispatch,
      IntConsumer status) {
    // The authorization callback uses a short transaction; token exchange follows after its return.
    authorize.run();
    McpConnectionData current = oauth == null ? connection : oauth.refreshIfNeeded(connection);
    Profile p = profile(current);
    URI uri = URI.create(p.getUrl());
    OutboundProxyConfig outboundProxy = resolveProxy(current, uri, p.isAllowLoopbackHttp());
    HttpClient.Builder httpBuilder =
        BoundedMcpHttpClient.builder(
            uri,
            p.isAllowLoopbackHttp(),
            authorize,
            dispatch,
            outboundProxy,
            allowProxyLoopback,
            status);
    // 2. SDK customizeRequest在传输构建时执行并保存Bearer头；每次实际发送仍由HTTP边界重新授权。
    Consumer<HttpRequest.Builder> headers = credentials.headers(current);
    String origin = uri.getScheme() + "://" + uri.getRawAuthority();
    McpClientTransport transport =
        switch (McpTransport.fromCode(p.getTransport())) {
          case STREAMABLE_HTTP ->
              HttpClientStreamableHttpTransport.builder(origin)
                  .endpoint(uri.getRawPath())
                  .clientBuilder(httpBuilder)
                  .customizeRequest(headers)
                  .openConnectionOnStartup(false)
                  .resumableStreams(false)
                  .build();
          case SSE ->
              HttpClientSseClientTransport.builder(origin)
                  .sseEndpoint(uri.getRawPath())
                  .clientBuilder(httpBuilder)
                  .customizeRequest(headers)
                  .build();
        };
    // 3. 显式限定初始化与请求时限，包装关闭时同时释放底层HTTP资源。
    AsyncSpec clientBuilder =
        McpClient.async(new ExplicitCatalogMcpTransport(transport))
            .requestTimeout(Duration.ofSeconds(15))
            .initializationTimeout(Duration.ofSeconds(10))
            .enableCallToolSchemaCaching(false)
            .clientInfo(new Implementation("dontskb-agent", "DontsKb Agent", "1"));
    ClientCapabilities capabilities = ClientCapabilities.builder().build();
    McpAsyncClient nativeClient = clientBuilder.capabilities(capabilities).build();
    McpClientWrapper wrapper =
        new BoundedMcpClientWrapper("dontskb-" + connection.id(), nativeClient, httpBuilder);
    try {
      wrapper.initialize().block(Duration.ofSeconds(15));
      return wrapper;
    } catch (RuntimeException e) {
      try {
        wrapper.close();
      } catch (RuntimeException ignored) {
        // 包装器的finally仍释放HTTP资源；关闭失败不能覆盖握手失败的公开错误。
      }
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  private OutboundProxyConfig resolveProxy(
      McpConnectionData connection, URI endpointUri, boolean allowLoopbackHttp) {
    if (proxyResolver == null
        || allowLoopbackHttp
        || !"https".equalsIgnoreCase(endpointUri.getScheme())) {
      return null;
    }
    return proxyResolver.resolve(connection.ownerId()).orElse(null);
  }

  public List<McpToolView> catalog(McpConnectionData connection, Runnable authorize) {
    return probes.catalog(connection, authorize);
  }

  public McpProperties.WriteTool writeDefinition(McpConnectionData c, String tool) {
    return probes.writeDefinition(c, tool);
  }

  public McpActionContent actionContent(
      McpConnectionData c, String tool, Map<String, Object> args) {
    return actions.actionContent(c, tool, args);
  }

  public ExternalReceipt perform(
      McpConnectionData c, McpActionContent action, String operation, Runnable authorize) {
    return perform(c, action, operation, authorize, () -> {});
  }

  public ExternalReceipt perform(
      McpConnectionData c,
      McpActionContent action,
      String operation,
      Runnable authorize,
      Runnable dispatched) {
    return actions.perform(c, action, operation, authorize, dispatched);
  }

  public String query(
      McpConnectionData connection, McpToolView tool, ToolCallParam param, Runnable authorize) {
    return actions.query(connection, tool, param, authorize);
  }
}
