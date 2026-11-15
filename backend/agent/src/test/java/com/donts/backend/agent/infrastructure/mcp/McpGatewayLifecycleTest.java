package com.donts.backend.agent.infrastructure.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.agent.infrastructure.mcp.transport.ExplicitCatalogMcpTransport;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.modelcontextprotocol.client.McpAsyncClient;
import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class McpGatewayLifecycleTest {
  @Test
  void closeWaitsForActualSessionDeleteBeforeReleasingHttpAndIsIdempotent() throws Exception {
    try (Session session = new Session(false)) {
      CompletableFuture<Void> closing = CompletableFuture.runAsync(session.wrapper::close);
      try {
        assertThat(session.deleteArrived.await(1, TimeUnit.SECONDS)).isTrue();
        assertThat(session.deletedSession.get()).isEqualTo("local-session");
        assertThat(closing).isNotDone();
        session.releaseDelete.countDown();
        closing.get(2, TimeUnit.SECONDS);
        assertThat(session.wrapper.isInitialized()).isFalse();
        session.assertHttpReleased();
        session.wrapper.close();
        assertThat(session.deletes.get()).isEqualTo(1);
        verify(session.nativeClient, never()).close();
      } finally {
        session.releaseDelete.countDown();
        closing.get(3, TimeUnit.SECONDS);
      }
    }
  }

  @Test
  void stalledSessionDeleteHasBoundedWaitAndFallsBackBeforeReleasingHttp() throws Exception {
    try (Session session = new Session(false)) {
      CompletableFuture<Void> closing = CompletableFuture.runAsync(session.wrapper::close);
      try {
        assertThat(session.deleteArrived.await(1, TimeUnit.SECONDS)).isTrue();
        closing.get(5, TimeUnit.SECONDS);
        verify(session.nativeClient).close();
        assertThat(session.wrapper.isInitialized()).isFalse();
        session.assertHttpReleased();
        session.wrapper.close();
        assertThat(session.deletes.get()).isEqualTo(1);
      } finally {
        session.releaseDelete.countDown();
        closing.get(3, TimeUnit.SECONDS);
      }
    }
  }

  @Test
  void failedSessionDeleteFallsBackAndRepeatedCloseDoesNotDeleteAgain() throws Exception {
    try (Session session = new Session(true)) {
      session.wrapper.close();
      assertThat(session.deleteArrived.await(1, TimeUnit.SECONDS)).isTrue();
      verify(session.nativeClient).close();
      assertThat(session.wrapper.isInitialized()).isFalse();
      session.assertHttpReleased();
      session.wrapper.close();
      assertThat(session.deletes.get()).isEqualTo(1);
    }
  }

  private static final class Session implements AutoCloseable {
    private final HttpServer server;
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final CountDownLatch deleteArrived = new CountDownLatch(1);
    private final CountDownLatch releaseDelete = new CountDownLatch(1);
    private final AtomicInteger deletes = new AtomicInteger();
    private final AtomicReference<String> deletedSession = new AtomicReference<>();
    private final AtomicReference<HttpClient> http = new AtomicReference<>();
    private final AtomicInteger posts = new AtomicInteger();
    private final URI endpoint;
    private final McpAsyncClient nativeClient;
    private final BoundedMcpClientWrapper wrapper;

    @SuppressWarnings("unchecked")
    private Session(boolean failDelete) throws Exception {
      server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      server.setExecutor(executor);
      server.createContext(
          "/mcp",
          exchange -> {
            try (exchange) {
              if (exchange.getRequestMethod().equals("DELETE")) {
                deletes.incrementAndGet();
                deletedSession.set(exchange.getRequestHeaders().getFirst("MCP-Session-ID"));
                deleteArrived.countDown();
                if (failDelete) {
                  return;
                }
                try {
                  if (!releaseDelete.await(8, TimeUnit.SECONDS)) {
                    return;
                  }
                } catch (InterruptedException interrupted) {
                  Thread.currentThread().interrupt();
                  return;
                }
                exchange.sendResponseHeaders(204, -1);
                return;
              }
              if (!exchange.getRequestMethod().equals("POST")) {
                exchange.sendResponseHeaders(405, -1);
                return;
              }
              posts.incrementAndGet();
              Map<String, Object> request =
                  JsonUtils.fromJson(
                      new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                      Map.class);
              Object id = request.get("id");
              if (id == null) {
                exchange.sendResponseHeaders(202, -1);
                return;
              }
              Map<String, Object> result =
                  Map.of(
                      "protocolVersion",
                      "2025-06-18",
                      "capabilities",
                      Map.of("tools", Map.of()),
                      "serverInfo",
                      Map.of("name", "session-fixture", "version", "1"));
              byte[] bytes =
                  JsonUtils.toJson(Map.of("jsonrpc", "2.0", "id", id, "result", result))
                      .getBytes(StandardCharsets.UTF_8);
              exchange.getResponseHeaders().set("Content-Type", "application/json");
              exchange.getResponseHeaders().set("MCP-Session-ID", "local-session");
              exchange.sendResponseHeaders(200, bytes.length);
              exchange.getResponseBody().write(bytes);
            }
          });
      server.start();
      endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/mcp");
      HttpClient.Builder builder = spy(BoundedMcpHttpClient.builder(endpoint, true));
      doAnswer(
              invocation -> {
                HttpClient built = (HttpClient) invocation.callRealMethod();
                http.set(built);
                return built;
              })
          .when(builder)
          .build();
      var transport =
          HttpClientStreamableHttpTransport.builder(
                  "http://127.0.0.1:" + server.getAddress().getPort())
              .endpoint("/mcp")
              .clientBuilder(builder)
              .openConnectionOnStartup(false)
              .resumableStreams(false)
              .build();
      nativeClient =
          spy(
              McpClient.async(new ExplicitCatalogMcpTransport(transport))
                  .requestTimeout(Duration.ofSeconds(5))
                  .initializationTimeout(Duration.ofSeconds(5))
                  .enableCallToolSchemaCaching(false)
                  .build());
      wrapper = new BoundedMcpClientWrapper("session-fixture", nativeClient, builder);
      wrapper.initialize().block(Duration.ofSeconds(5));
      assertThat(wrapper.isInitialized()).isTrue();
    }

    private void assertHttpReleased() {
      int before = posts.get();
      assertThatThrownBy(
              () ->
                  http.get()
                      .sendAsync(
                          HttpRequest.newBuilder(endpoint)
                              .POST(HttpRequest.BodyPublishers.ofString("{}"))
                              .build(),
                          HttpResponse.BodyHandlers.ofString())
                      .get(1, TimeUnit.SECONDS))
          .hasCauseInstanceOf(java.util.concurrent.RejectedExecutionException.class);
      assertThat(posts.get()).isEqualTo(before);
    }

    @Override
    public void close() {
      releaseDelete.countDown();
      try {
        wrapper.close();
      } finally {
        server.stop(0);
        executor.close();
      }
    }
  }
}
