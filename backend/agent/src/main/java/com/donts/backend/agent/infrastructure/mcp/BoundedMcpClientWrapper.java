package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.tool.mcp.McpAsyncClientWrapper;
import io.modelcontextprotocol.client.McpAsyncClient;
import io.modelcontextprotocol.spec.McpSchema;
import io.modelcontextprotocol.spec.McpSchema.ListToolsResult;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import reactor.core.publisher.Mono;

/**
 * 只握手的原生客户端适配；目录仅经显式、有累计预算的单页请求发现。
 */
final class BoundedMcpClientWrapper extends McpAsyncClientWrapper {
  /**
   * 单次显式发现最多请求的页面数，空页同样计入。
   */
  private static final int MAX_PAGES = 20;

  /**
   * 未经筛选的远端目录工具总数上限。
   */
  private static final int MAX_TOOLS = 256;

  /**
   * 所有目录页序列化后的累计字节预算，包含cursor和远端元数据。
   */
  private static final int MAX_DIRECTORY_BYTES = 1048576;

  /**
   * 整次显式发现的期限，不能随翻页重置。
   */
  private static final Duration DISCOVERY_TIMEOUT = Duration.ofSeconds(15);

  /**
   * 等待原生协议层会话关闭的期限，超时后立即取消并释放本地资源。
   */
  private static final Duration CLOSE_TIMEOUT = Duration.ofSeconds(2);

  /**
   * 提供独立握手和有参单页请求的固定版原生SDK客户端。
   */
  private final McpAsyncClient nativeClient;

  /**
   * 本连接拥有的HTTP资源，原生close失败时仍必须释放。
   */
  private final HttpClient.Builder httpBuilder;

  BoundedMcpClientWrapper(
      String name, McpAsyncClient nativeClient, HttpClient.Builder httpBuilder) {
    super(name, nativeClient);
    this.nativeClient = nativeClient;
    this.httpBuilder = httpBuilder;
    setPropagateMeta(false);
  }

  @Override
  public Mono<Void> initialize() {
    // AgentScope 2.0.4默认initialize会全量发现并缓存；这里仅进行SDK原生握手。
    return Mono.defer(
        () ->
            initialized
                ? Mono.empty()
                : nativeClient.initialize().doOnSuccess(result -> initialized = true).then());
  }

  @Override
  public Mono<List<Tool>> listTools() {
    return Mono.defer(
            () -> {
              if (!initialized) {
                return Mono.error(new IllegalStateException("MCP client not initialized"));
              }
              return page(McpSchema.FIRST_PAGE, new Directory());
            })
        .timeout(DISCOVERY_TIMEOUT);
  }

  private Mono<List<Tool>> page(String cursor, Directory directory) {
    return Mono.defer(
        () -> {
          // 在发出下一页请求前计数，远端空页或不断变化的cursor不能延长发现。
          if (++directory.pages > MAX_PAGES) {
            return Mono.error(new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE));
          }
          return nativeClient
              .listTools(cursor)
              .flatMap(
                  result -> {
                    directory.accept(result);
                    String next = result.nextCursor();
                    if (next == null || next.isEmpty()) {
                      return Mono.just(List.copyOf(directory.tools));
                    }
                    if (!directory.cursors.add(next)) {
                      return Mono.error(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
                    }
                    return page(next, directory);
                  });
        });
  }

  @Override
  public void close() {
    try {
      try {
        // SDK立即close仅异步订阅DELETE；必须先有界等待协议层关闭，再释放HTTP。
        nativeClient.closeGracefully().block(CLOSE_TIMEOUT);
      } catch (RuntimeException ignored) {
        nativeClient.close();
      }
    } finally {
      initialized = false;
      cachedTools.clear();
      BoundedMcpHttpClient.release(httpBuilder);
    }
  }

  /**
   * 一次发现私有的累计状态，未通过预算的页面不追加到工具集合。
   */
  private static final class Directory {
    /**
     * 已通过预算检查的远端工具。
     */
    private final List<Tool> tools = new ArrayList<>();

    /**
     * 已使用或即将使用的cursor，最多保留页数上限个。
     */
    private final Set<String> cursors = new HashSet<>();

    /**
     * 已计入的请求页数。
     */
    private int pages;

    /**
     * 已通过检查的目录页累计序列化字节数。
     */
    private int bytes;

    /** Tool identifiers must be unique across all pages. */
    private final Set<String> names = new HashSet<>();

    private void accept(ListToolsResult result) {
      if (result.tools() == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      int pageBytes = JsonUtils.toJson(result).getBytes(StandardCharsets.UTF_8).length;
      if (result.tools().size() > MAX_TOOLS - tools.size()
          || pageBytes > MAX_DIRECTORY_BYTES - bytes) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      for (Tool tool : result.tools()) {
        if (tool == null
            || tool.name() == null
            || tool.name().isBlank()
            || !names.add(tool.name())
            || tool.name().length() > 200
            || tool.description() != null && tool.description().length() > 2000) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
      }
      bytes += pageBytes;
      tools.addAll(result.tools());
    }
  }
}
