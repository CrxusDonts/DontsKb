package com.donts.backend.agent.infrastructure.tavily;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class TavilyClientTest {
  final HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
  final ExecutorService workers = Executors.newVirtualThreadPerTaskExecutor();
  TavilyClient client;

  TavilyClientTest() throws Exception {
    server.setExecutor(workers);
  }

  TavilyClient open(Duration timeout) {
    server.start();
    var connections =
        com.donts.backend.agent.ToolServiceFixtures.connections("test-secret-never-in-body", null);
    client =
        new TavilyClient(
            connections,
            URI.create("http://127.0.0.1:" + server.getAddress().getPort()),
            timeout,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    return client;
  }

  @AfterEach
  void close() {
    if (client != null) client.close();
    server.stop(0);
    workers.shutdownNow();
  }

  @Test
  void dispatchUsesTheRequestedOwnerAndImmutableVersionAfterRotation() {
    var connections =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections.class);
    org.mockito.Mockito.when(
            connections.pinned(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString()))
        .thenAnswer(
            i -> {
              String owner = i.getArgument(0);
              String version = i.getArgument(2);
              if (!owner.equals("owner") || !version.equals("old-version")) {
                throw new com.donts.backend.common.error.BusinessException(
                    com.donts.backend.common.error.ErrorCode.NOT_FOUND);
              }
              return new com.donts.backend.agent.application.serviceconfig.port
                  .ToolServiceConnection(
                  owner, i.getArgument(1), version, "old-owner-key", null, false, null);
            });
    AtomicInteger count = new AtomicInteger();
    server.createContext(
        "/search",
        e -> {
          assertThat(e.getRequestHeaders().getFirst("Authorization"))
              .isEqualTo("Bearer old-owner-key");
          count.incrementAndGet();
          byte[] body = "{\"request_id\":\"r\",\"results\":[]}".getBytes(StandardCharsets.UTF_8);
          e.sendResponseHeaders(200, body.length);
          e.getResponseBody().write(body);
          e.close();
        });
    server.start();
    client =
        new TavilyClient(
            connections,
            URI.create("http://127.0.0.1:" + server.getAddress().getPort()),
            Duration.ofSeconds(2),
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    TavilyRequest request = TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q"));
    client.execute("owner", "old-version", request, () -> {}, () -> true);
    assertThatThrownBy(() -> client.execute("other", "old-version", request, () -> {}, () -> true))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThat(count).hasValue(1);
  }

  @Test
  void disablingBetweenTaskAuthorizationAndSendPreventsTheActualRequest() {
    var connections = com.donts.backend.agent.ToolServiceFixtures.connections();
    AtomicBoolean enabled = new AtomicBoolean(true);
    org.mockito.Mockito.when(
            connections.pinned(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString()))
        .thenAnswer(
            i -> {
              if (!enabled.get())
                throw new com.donts.backend.common.error.BusinessException(
                    com.donts.backend.common.error.ErrorCode.DEPENDENCY_UNAVAILABLE);
              return new com.donts.backend.agent.application.serviceconfig.port
                  .ToolServiceConnection(
                  i.getArgument(0), i.getArgument(1), i.getArgument(2), "key", null, false, null);
            });
    AtomicInteger count = new AtomicInteger();
    server.createContext(
        "/search",
        e -> {
          count.incrementAndGet();
          e.sendResponseHeaders(200, -1);
          e.close();
        });
    server.start();
    client =
        new TavilyClient(
            connections,
            URI.create("http://127.0.0.1:" + server.getAddress().getPort()),
            Duration.ofSeconds(2),
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    TavilyRequest request = TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q"));
    assertThatThrownBy(
            () -> client.execute("owner", "version", request, () -> enabled.set(false), () -> true))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThat(count).hasValue(0);
  }

  @Test
  void usesBearerHeaderAndTheRealFiveEndpointShapes() {
    AtomicInteger calls = new AtomicInteger();
    server.createContext(
        "/",
        exchange -> {
          assertThat(exchange.getRequestHeaders().getFirst("Authorization"))
              .isEqualTo("Bearer test-secret-never-in-body");
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          assertThat(body).doesNotContain("test-secret", "api_key");
          String path = exchange.getRequestURI().getPath();
          if (!exchange.getRequestMethod().equals("GET")) {
            JsonNode json = JsonUtils.fromJson(body, JsonNode.class);
            if (!path.equals("/research"))
              assertThat(json.path("include_usage").asBoolean()).isTrue();
            if (path.equals("/research")) assertThat(json.path("model").asText()).isEqualTo("mini");
          } else {
            assertThat(path).isEqualTo("/research/00000000-0000-4000-8000-000000000001");
          }
          calls.incrementAndGet();
          String result =
              path.startsWith("/research")
                  ? "{\"request_id\":\"00000000-0000-4000-8000-000000000001\",\"status\":\"pending\"}"
                  : "{\"request_id\":\"fixture\",\"results\":[{\"title\":\"Source\",\"url\":\"https://example.org/\",\"content\":\"Verified source\",\"raw_content\":\"Extracted text\"}]}";
          byte[] bytes = result.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "application/json");
          exchange.sendResponseHeaders(
              path.equals("/research") ? 201 : path.startsWith("/research/") ? 202 : 200,
              bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    TavilyClient api = open(Duration.ofSeconds(3));
    api.execute(
        "owner",
        "version",
        TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "test")),
        () -> {},
        () -> true);
    api.execute(
        "owner",
        "version",
        TavilyRequest.parse(
            TavilyOperation.EXTRACT, Map.of("urls", List.of("https://example.org/"))),
        () -> {},
        () -> true);
    api.execute(
        "owner",
        "version",
        TavilyRequest.parse(TavilyOperation.CRAWL, Map.of("url", "https://example.org/")),
        () -> {},
        () -> true);
    TavilyResponse research =
        api.execute(
            "owner",
            "version",
            TavilyRequest.parse(TavilyOperation.RESEARCH, Map.of("input", "test")),
            () -> {},
            () -> true);
    assertThat(research.requestId()).isEqualTo("00000000-0000-4000-8000-000000000001");
    api.execute(
        "owner",
        "version",
        TavilyRequest.parse(TavilyOperation.RESULT, Map.of("researchId", research.requestId())),
        () -> {},
        () -> true);
    assertThat(calls).hasValue(5);
  }

  @Test
  void refusesRedirectWithoutSendingTheSecretToAnotherEndpoint() {
    AtomicInteger redirected = new AtomicInteger();
    server.createContext(
        "/search",
        e -> {
          e.getResponseHeaders().set("Location", "/trap");
          e.sendResponseHeaders(302, -1);
          e.close();
        });
    server.createContext(
        "/trap",
        e -> {
          redirected.incrementAndGet();
          e.sendResponseHeaders(200, -1);
          e.close();
        });
    TavilyClient api = open(Duration.ofSeconds(2));
    assertThatThrownBy(
            () ->
                api.execute(
                    "owner",
                    "version",
                    TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q")),
                    () -> {},
                    () -> true))
        .isInstanceOf(TavilyCallException.class)
        .hasMessageNotContaining("test-secret");
    assertThat(redirected).hasValue(0);
  }

  @Test
  void rejectsOversizedBodiesAndNeverEchoesProviderErrorsOrCredentials() {
    server.createContext(
        "/search",
        e -> {
          byte[] b = new byte[524289];
          e.sendResponseHeaders(200, b.length);
          try {
            e.getResponseBody().write(b);
          } catch (Exception ignored) {
          }
          e.close();
        });
    server.createContext(
        "/extract",
        e -> {
          byte[] b = "test-secret-never-in-body".getBytes(StandardCharsets.UTF_8);
          e.sendResponseHeaders(401, b.length);
          e.getResponseBody().write(b);
          e.close();
        });
    TavilyClient api = open(Duration.ofSeconds(2));
    assertThatThrownBy(
            () ->
                api.execute(
                    "owner",
                    "version",
                    TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q")),
                    () -> {},
                    () -> true))
        .isInstanceOf(TavilyCallException.class)
        .hasMessageNotContaining("test-secret");
    assertThatThrownBy(
            () ->
                api.execute(
                    "owner",
                    "version",
                    TavilyRequest.parse(
                        TavilyOperation.EXTRACT, Map.of("urls", List.of("https://example.org/"))),
                    () -> {},
                    () -> true))
        .isInstanceOf(TavilyCallException.class)
        .hasMessageNotContaining("test-secret");
  }

  @Test
  void checksAuthorizationImmediatelyBeforeDispatchAndCancelsRealPendingRequests()
      throws Exception {
    CountDownLatch received = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    server.createContext(
        "/search",
        e -> {
          received.countDown();
          try {
            release.await(3, TimeUnit.SECONDS);
            e.sendResponseHeaders(200, -1);
          } catch (Exception ignored) {
          } finally {
            e.close();
          }
        });
    TavilyClient api = open(Duration.ofSeconds(2));
    TavilyRequest request = TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q"));
    assertThatThrownBy(
            () ->
                api.execute(
                    "owner",
                    "version",
                    request,
                    () -> {
                      throw new IllegalStateException("revoked");
                    },
                    () -> true))
        .hasMessage("revoked");
    assertThat(received.getCount()).isEqualTo(1);
    AtomicBoolean active = new AtomicBoolean(true);
    Future<?> pending =
        workers.submit(() -> api.execute("owner", "version", request, () -> {}, active::get));
    assertThat(received.await(2, TimeUnit.SECONDS)).isTrue();
    active.set(false);
    assertThatThrownBy(() -> pending.get(1, TimeUnit.SECONDS))
        .hasCauseInstanceOf(CancellationException.class);
    release.countDown();
  }

  @Test
  void absoluteDeadlineAppliesWhenTheBodyNeverFinishes() {
    server.createContext(
        "/search",
        e -> {
          e.sendResponseHeaders(200, 0);
          try {
            e.getResponseBody().write('{');
            e.getResponseBody().flush();
            Thread.sleep(2000);
          } catch (Exception ignored) {
          } finally {
            e.close();
          }
        });
    TavilyClient api = open(Duration.ofMillis(150));
    long before = System.nanoTime();
    assertThatThrownBy(
            () ->
                api.execute(
                    "owner",
                    "version",
                    TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q")),
                    () -> {},
                    () -> true))
        .isInstanceOf(TavilyCallException.class);
    assertThat(Duration.ofNanos(System.nanoTime() - before)).isLessThan(Duration.ofSeconds(1));
  }

  @Test
  void routesHttpsRequestsThroughOutboundProxyWithBothProxyAndUpstreamAuthHeaders() {
    var seenUrls = new java.util.concurrent.CopyOnWriteArrayList<String>();
    var connections =
        com.donts.backend.agent.ToolServiceFixtures.connections("tavily-api-key", null);
    server.createContext(
        "/proxy",
        e -> {
          seenUrls.add(e.getRequestMethod() + " " + e.getRequestURI());
          assertThat(e.getRequestHeaders().getFirst("X-Proxy-Authorization"))
              .isEqualTo("Bearer tavily-proxy-tok");
          assertThat(e.getRequestHeaders().getFirst("Authorization"))
              .isEqualTo("Bearer tavily-api-key");
          String requestJson =
              new String(e.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          assertThat(requestJson).contains("\"query\":\"cf proxy test\"");
          byte[] responseJson =
              "{\"request_id\":\"r-proxy\",\"results\":[{\"title\":\"Proxied\",\"url\":\"https://example.com\",\"content\":\"ok\",\"score\":0.9}]}"
                  .getBytes(StandardCharsets.UTF_8);
          e.sendResponseHeaders(200, responseJson.length);
          e.getResponseBody().write(responseJson);
          e.close();
        });
    server.start();

    client =
        new TavilyClient(
            connections,
            URI.create("https://api.tavily.com"),
            Duration.ofSeconds(5),
            owner ->
                java.util.Optional.of(
                    new com.donts.backend.common.net.OutboundProxyConfig(
                        "http://127.0.0.1:" + server.getAddress().getPort(), "tavily-proxy-tok")));

    TavilyResponse response =
        client.execute(
            "owner",
            "version",
            TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "cf proxy test")),
            () -> {},
            () -> true);
    assertThat(seenUrls).containsExactly("POST /proxy?url=https%3A%2F%2Fapi.tavily.com%2Fsearch");
    assertThat(response.status()).isEqualTo("completed");
    assertThat(response.text()).contains("Proxied").contains("https://example.com");
  }
}
