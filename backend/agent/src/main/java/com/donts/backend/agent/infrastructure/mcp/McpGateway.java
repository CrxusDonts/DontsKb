package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.agent.infrastructure.mcp.transport.ExplicitCatalogMcpTransport;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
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

  public McpGateway(McpProperties properties) {
    this.properties = properties;
    this.probes = new CatalogProbes(this);
    this.actions = new ActionExecutor(this);
    this.credentials = new CredentialCodec(properties);
  }

  public McpProperties.Profile profile(String id) {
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
    // 1. 从部署配置选定端点与安全HTTP边界；不接受模型指定的任意URL。
    Profile p = profile(connection.profile());
    URI uri = URI.create(p.getUrl());
    HttpClient.Builder httpBuilder =
        BoundedMcpHttpClient.builder(uri, p.isAllowLoopbackHttp(), authorize, dispatch);
    // 2. SDK customizeRequest在传输构建时执行并保存Bearer头；每次实际发送仍由HTTP边界重新授权。
    Consumer<HttpRequest.Builder> headers = credentials.headers(connection);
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
      McpConnectionData c,
      McpActionContent action,
      String operation,
      boolean lookup,
      Runnable authorize) {
    return perform(c, action, operation, lookup, authorize, () -> {});
  }

  public ExternalReceipt perform(
      McpConnectionData c,
      McpActionContent action,
      String operation,
      boolean lookup,
      Runnable authorize,
      Runnable dispatched) {
    return actions.perform(c, action, operation, lookup, authorize, dispatched);
  }

  public String query(
      McpConnectionData connection, McpToolView tool, ToolCallParam param, Runnable authorize) {
    return actions.query(connection, tool, param, authorize);
  }
}
