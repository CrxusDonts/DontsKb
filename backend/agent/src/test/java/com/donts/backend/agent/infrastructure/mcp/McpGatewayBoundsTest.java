package com.donts.backend.agent.infrastructure.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.modelcontextprotocol.client.McpAsyncClient;
import io.modelcontextprotocol.spec.McpSchema;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import java.util.function.IntFunction;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Mono;

class McpGatewayBoundsTest {
  @Test
  void handshakeDoesNotDiscoverOrCacheTheDirectory() throws Exception {
    try (Endpoint endpoint = new Endpoint(page -> page(List.of(tool("read")), null))) {
      try (McpClientWrapper client = endpoint.gateway.open(endpoint.connection(), () -> {})) {
        assertThat(client.isInitialized()).isTrue();
        assertThat(client.isPropagateMeta()).isFalse();
        assertThat(endpoint.lists.get()).isZero();
        assertThat(client.getCachedTool("read")).isNull();
      }
    }
  }

  @Test
  void explicitCatalogUsesEachCursorOnceAndKeepsDeploymentAcl() throws Exception {
    try (Endpoint endpoint =
        new Endpoint(
            index ->
                index == 1
                    ? page(List.of(tool("read")), "second")
                    : page(List.of(tool("untrusted")), null))) {
      List<McpToolView> result = endpoint.gateway.catalog(endpoint.connection(), () -> {});
      assertThat(result).extracting(McpToolView::name).containsExactly("read", "untrusted");
      assertThat(result).extracting(McpToolView::risk).containsExactly("read", "content");
      assertThat(endpoint.cursors).containsExactly("<first>", "second");
    }
  }

  @Test
  void catalogsLargerThanTwentySpanPagesAndRemainUsable() throws Exception {
    try (Endpoint endpoint =
        new Endpoint(index -> page(tools(index, 24), index == 1 ? "next" : null))) {
      List<McpToolView> discovered = endpoint.gateway.catalog(endpoint.connection(), () -> {});
      assertThat(discovered).hasSize(48);
      assertThat(endpoint.cursors).containsExactly("<first>", "next");
    }
  }

  @Test
  void excessToolsStopBeforeRequestingTheFollowingPage() throws Exception {
    try (Endpoint endpoint = new Endpoint(index -> page(tools(index, 140), "page-" + index))) {
      assertPayloadTooLarge(endpoint);
      assertThat(endpoint.lists.get()).isEqualTo(2);
    }
  }

  @Test
  void repeatedCursorFailsBeforeFollowingItAgain() throws Exception {
    try (Endpoint endpoint = new Endpoint(index -> page(List.of(), "same"))) {
      assertThatThrownBy(() -> endpoint.gateway.catalog(endpoint.connection(), () -> {}))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
      assertThat(endpoint.lists.get()).isEqualTo(2);
    }
  }

  @Test
  void emptyPagesCannotBypassThePageBudget() throws Exception {
    try (Endpoint endpoint = new Endpoint(index -> page(List.of(), "page-" + index))) {
      assertPayloadTooLarge(endpoint);
      assertThat(endpoint.lists.get()).isEqualTo(20);
    }
  }

  @Test
  void cumulativeRemoteDirectoryBytesStopBeforeTheNextPage() throws Exception {
    try (Endpoint endpoint =
        new Endpoint(
            index ->
                Map.of(
                    "tools",
                    List.of(tool("read-" + index)),
                    "_meta",
                    Map.of("padding", "x".repeat(290000)),
                    "nextCursor",
                    "page-" + index))) {
      assertPayloadTooLarge(endpoint);
      assertThat(endpoint.lists.get()).isEqualTo(4);
    }
  }

  @Test
  void queryUsesFrozenDefinitionWithoutDiscoveryOrMetadata() throws Exception {
    try (Endpoint endpoint = new Endpoint(index -> page(List.of(tool("read")), null))) {
      AtomicInteger authorizations = new AtomicInteger();
      ToolUseBlock use =
          ToolUseBlock.builder().id("internal-call-id").name("query").input(Map.of()).build();
      ToolCallParam param = ToolCallParam.builder().toolUseBlock(use).input(Map.of()).build();
      McpToolView tool = new McpToolView("read", "Read", "read", true, Map.of("type", "object"));
      assertThat(
              endpoint.gateway.query(
                  endpoint.connection(), tool, param, authorizations::incrementAndGet))
          .isEqualTo("ok");
      assertThat(endpoint.lists.get()).isZero();
      assertThat(endpoint.calls).hasSize(1);
      assertThat(((Map<?, ?>) endpoint.calls.getFirst().get("params")).containsKey("_meta"))
          .isFalse();
      assertThat(authorizations.get()).isGreaterThanOrEqualTo(3);
    }
  }

  @Test
  void approvedActionUsesFrozenDefinitionWithoutDirectoryPrefetch() throws Exception {
    try (Endpoint endpoint = new Endpoint(index -> page(List.of(tool("read")), null))) {
      Map<String, Object> schema =
          Map.of("type", "object", "properties", Map.of("title", Map.of("type", "string")));
      List<McpToolView> frozen =
          List.of(new McpToolView("write", "Write", "content", false, schema));
      McpConnectionData connection =
          McpConnectionData.builder()
              .id("connection")
              .ownerId("owner")
              .name("Test")
              .profile("test")
              .catalog(JsonUtils.toJson(frozen))
              .revision(1)
              .fingerprint("test")
              .build();
      Map<String, Object> approved = Map.of("title", "只提交获准的标题");
      var action = endpoint.gateway.actionContent(connection, "write", approved);
      endpoint.callResult =
          request ->
              Map.of(
                  "isError", false,
                  "structuredContent", Map.of("number", 17),
                  "content",
                      List.of(
                          Map.of("type", "text", "text", "created"),
                          Map.of(
                              "type",
                              "resource_link",
                              "uri",
                              "https://example.test/task/17",
                              "name",
                              "task")));
      AtomicInteger dispatches = new AtomicInteger();
      var receipt =
          endpoint.gateway.perform(
              connection, action, "operation", () -> {}, dispatches::incrementAndGet);
      assertThat(receipt.status()).isEqualTo("applied");
      assertThat(receipt.result().structuredContent()).isEqualTo(Map.of("number", 17));
      assertThat(receipt.result().resources())
          .singleElement()
          .satisfies(
              resource -> assertThat(resource.uri()).isEqualTo("https://example.test/task/17"));
      assertThat(endpoint.lists.get()).isZero();
      assertThat(endpoint.calls).hasSize(1);
      var parameters = (Map<?, ?>) endpoint.calls.getFirst().get("params");
      assertThat(parameters.get("arguments")).isEqualTo(approved);
      assertThat(parameters.containsKey("_meta")).isFalse();
      assertThat(dispatches.get()).isEqualTo(1);
    }
  }

  @Test
  void remoteDirectoryChangeNotificationCannotTriggerImplicitDiscovery() throws Exception {
    try (Endpoint endpoint = new Endpoint(index -> page(List.of(), "page-" + index))) {
      endpoint.notifyOnCall = true;
      ToolUseBlock use =
          ToolUseBlock.builder().id("internal-call-id").name("query").input(Map.of()).build();
      ToolCallParam param = ToolCallParam.builder().toolUseBlock(use).input(Map.of()).build();
      McpToolView tool = new McpToolView("read", "Read", "read", true, Map.of("type", "object"));
      assertThat(endpoint.gateway.query(endpoint.connection(), tool, param, () -> {}))
          .isEqualTo("ok");
      assertThat(endpoint.lists.get()).isZero();
    }
  }

  @Test
  void failedNativeCloseStillReleasesTheHttpClient() {
    AtomicInteger releases = new AtomicInteger();
    McpSchema.InitializeResult initialized =
        new McpSchema.InitializeResult(
            "2025-06-18",
            McpSchema.ServerCapabilities.builder().tools(false).build(),
            new McpSchema.Implementation("test", "1"),
            null);
    try (var clients =
            mockConstruction(
                McpAsyncClient.class,
                (client, context) -> {
                  when(client.initialize()).thenReturn(Mono.just(initialized));
                  when(client.listTools())
                      .thenReturn(Mono.just(new McpSchema.ListToolsResult(List.of(), null)));
                  when(client.closeGracefully())
                      .thenReturn(Mono.error(new IllegalStateException("graceful close failed")));
                  doThrow(new IllegalStateException("close failed")).when(client).close();
                });
        var http = mockStatic(BoundedMcpHttpClient.class, CALLS_REAL_METHODS)) {
      http.when(() -> BoundedMcpHttpClient.release(any()))
          .thenAnswer(
              call -> {
                releases.incrementAndGet();
                return call.callRealMethod();
              });
      McpProperties properties = properties("http://127.0.0.1:1/mcp");
      McpGateway gateway = new McpGateway(properties, null, null, null);
      McpClientWrapper client = gateway.open(connection(), () -> {});
      assertThatThrownBy(client::close).isInstanceOf(IllegalStateException.class);
      assertThat(client.isInitialized()).isFalse();
      assertThat(releases.get()).isEqualTo(1);
    }
  }

  @Test
  void initializationFailureAndFailedCloseReleaseResourcesWithoutLeakingNativeFailure() {
    AtomicInteger releases = new AtomicInteger();
    try (var clients =
            mockConstruction(
                McpAsyncClient.class,
                (client, context) -> {
                  when(client.initialize())
                      .thenReturn(Mono.error(new IllegalStateException("initialization failed")));
                  when(client.closeGracefully())
                      .thenReturn(Mono.error(new IllegalStateException("graceful close failed")));
                  doThrow(new IllegalStateException("close failed")).when(client).close();
                });
        var http = mockStatic(BoundedMcpHttpClient.class, CALLS_REAL_METHODS)) {
      http.when(() -> BoundedMcpHttpClient.release(any()))
          .thenAnswer(
              call -> {
                releases.incrementAndGet();
                return call.callRealMethod();
              });
      McpGateway gateway = new McpGateway(properties("http://127.0.0.1:1/mcp"), null, null, null);
      assertThatThrownBy(() -> gateway.open(connection(), () -> {}))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
      assertThat(releases.get()).isEqualTo(1);
    }
  }

  private static void assertPayloadTooLarge(Endpoint endpoint) {
    assertThatThrownBy(() -> endpoint.gateway.catalog(endpoint.connection(), () -> {}))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
  }

  private static Map<String, Object> page(List<Map<String, Object>> tools, String cursor) {
    if (cursor == null) {
      return Map.of("tools", tools);
    }
    return Map.of("tools", tools, "nextCursor", cursor);
  }

  private static Map<String, Object> tool(String name) {
    return Map.of(
        "name",
        name,
        "description",
        "Read",
        "inputSchema",
        Map.of("type", "object"),
        "annotations",
        Map.of("readOnlyHint", true));
  }

  private static List<Map<String, Object>> tools(int page, int size) {
    List<Map<String, Object>> tools = new ArrayList<>();
    for (int index = 0; index < size; index++) {
      tools.add(tool("tool-" + page + "-" + index));
    }
    return tools;
  }

  private static McpProperties properties(String url) {
    McpProperties properties = new McpProperties();
    McpProperties.Profile profile = new McpProperties.Profile();
    profile.setUrl(url);
    profile.setAllowLoopbackHttp(true);
    profile.setReadTools(Set.of("read"));
    properties.setProfiles(Map.of("test", profile));
    return properties;
  }

  private static McpConnectionData connection() {
    return McpConnectionData.builder()
        .id("connection")
        .ownerId("owner")
        .name("Test")
        .profile("test")
        .catalog(
            JsonUtils.toJson(
                List.of(new McpToolView("read", "Read", "read", true, Map.of("type", "object")))))
        .revision(1)
        .fingerprint("test")
        .build();
  }

  private static final class Endpoint implements AutoCloseable {
    private final HttpServer server;
    private final java.util.concurrent.ExecutorService executor =
        java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();
    private final AtomicInteger lists = new AtomicInteger();
    private final List<String> cursors = new CopyOnWriteArrayList<>();
    private final List<Map<String, Object>> calls = new CopyOnWriteArrayList<>();
    private final McpGateway gateway;
    private Function<Map<String, Object>, Map<String, Object>> callResult =
        request ->
            Map.of("content", List.of(Map.of("type", "text", "text", "ok")), "isError", false);
    private boolean notifyOnCall;

    @SuppressWarnings("unchecked")
    private Endpoint(IntFunction<Map<String, Object>> directory) throws Exception {
      server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      server.setExecutor(executor);
      server.createContext(
          "/mcp",
          exchange -> {
            try (exchange) {
              if (!exchange.getRequestMethod().equals("POST")) {
                exchange.sendResponseHeaders(405, -1);
                return;
              }
              Map<String, Object> request =
                  JsonUtils.fromJson(
                      new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                      Map.class);
              Object id = request.get("id");
              if (id == null) {
                exchange.sendResponseHeaders(202, -1);
                return;
              }
              Object result;
              String method = (String) request.get("method");
              if (method.equals("initialize")) {
                result =
                    Map.of(
                        "protocolVersion",
                        "2025-06-18",
                        "capabilities",
                        Map.of("tools", Map.of()),
                        "serverInfo",
                        Map.of("name", "fixture", "version", "1"));
              } else if (method.equals("tools/list")) {
                Map<?, ?> params = (Map<?, ?>) request.get("params");
                Object cursor = params == null ? null : params.get("cursor");
                cursors.add(cursor == null ? "<first>" : cursor.toString());
                int index = lists.incrementAndGet();
                result = index > 30 ? page(List.of(), null) : directory.apply(index);
              } else {
                calls.add(request);
                result = callResult.apply(request);
              }
              byte[] bytes =
                  JsonUtils.toJson(Map.of("jsonrpc", "2.0", "id", id, "result", result))
                      .getBytes(StandardCharsets.UTF_8);
              if (notifyOnCall && method.equals("tools/call")) {
                String notification =
                    JsonUtils.toJson(
                        Map.of("jsonrpc", "2.0", "method", "notifications/tools/list_changed"));
                bytes =
                    ("event: message\ndata: "
                            + notification
                            + "\n\nevent: message\ndata: "
                            + new String(bytes, StandardCharsets.UTF_8)
                            + "\n\n")
                        .getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
              } else {
                exchange.getResponseHeaders().set("Content-Type", "application/json");
              }
              exchange.sendResponseHeaders(200, bytes.length);
              exchange.getResponseBody().write(bytes);
            }
          });
      server.start();
      gateway =
          new McpGateway(
              properties("http://127.0.0.1:" + server.getAddress().getPort() + "/mcp"),
              null,
              null,
              null);
    }

    private McpConnectionData connection() {
      return McpGatewayBoundsTest.connection();
    }

    @Override
    public void close() {
      server.stop(0);
      executor.close();
    }
  }

  @Test
  void routesHttpsMcpRequestsThroughOutboundProxyPreservingUpstreamAuthAndOriginalUri()
      throws Exception {
    HttpServer proxyServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();
    proxyServer.setExecutor(executor);
    var seen = new CopyOnWriteArrayList<String>();
    proxyServer.createContext(
        "/proxy",
        exchange -> {
          try (exchange) {
            seen.add(exchange.getRequestMethod() + " " + exchange.getRequestURI());
            assertThat(exchange.getRequestHeaders().getFirst("X-Proxy-Authorization"))
                .isEqualTo("Bearer mcp-proxy-token");
            assertThat(exchange.getRequestHeaders().getFirst("Authorization"))
                .isEqualTo("Bearer upstream-mcp-secret");
            byte[] response =
                "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"ok\":true}}"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
          }
        });
    proxyServer.start();
    try {
      java.net.URI mcpTarget = java.net.URI.create("https://mcp.example.com/mcp");
      var proxyConfig =
          new com.donts.backend.common.net.OutboundProxyConfig(
              "http://127.0.0.1:" + proxyServer.getAddress().getPort(), "mcp-proxy-token");
      java.net.http.HttpClient http =
          BoundedMcpHttpClient.builder(mcpTarget, false, () -> {}, body -> {}, proxyConfig, true)
              .build();
      try (http) {
        java.net.http.HttpRequest req =
            java.net.http.HttpRequest.newBuilder(mcpTarget)
                .header("Authorization", "Bearer upstream-mcp-secret")
                .header("Content-Type", "application/json")
                .POST(java.net.http.HttpRequest.BodyPublishers.ofString("{\"jsonrpc\":\"2.0\"}"))
                .build();
        java.net.http.HttpResponse<String> resp =
            http.send(req, java.net.http.HttpResponse.BodyHandlers.ofString());
        assertThat(resp.statusCode()).isEqualTo(200);
        assertThat(resp.uri()).isEqualTo(mcpTarget);
        assertThat(resp.body()).contains("\"ok\":true");
        assertThat(seen).containsExactly("POST /proxy?url=https%3A%2F%2Fmcp.example.com%2Fmcp");
      }
    } finally {
      proxyServer.stop(0);
      executor.close();
    }
  }
}
