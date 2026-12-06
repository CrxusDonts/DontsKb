package com.donts.backend.agent.infrastructure.engine.embedding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.embedding.dto.EmbeddingApiStyle;
import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class HttpEmbeddingClientTest {
  private static final String OWNER_ID = "owner-1";
  private static final String PROVIDER_ID = "00000000-0000-4000-8000-000000000020";
  private static final String SECRET_KEY = "sk-very-secret-canary-key-12345";
  private static final String PROXY_TOKEN = "proxy-secret-token-67890";

  private HttpServer server;
  private OutboundProxyResolver proxyResolver;
  private HttpEmbeddingClient client;
  private final List<CountDownLatch> pendingLatches = new CopyOnWriteArrayList<>();

  @BeforeEach
  void setUp() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.start();
    proxyResolver = mock(OutboundProxyResolver.class);
    EmbeddingProperties properties = new EmbeddingProperties();
    properties.setAllowLoopbackHttp(true);
    client = new HttpEmbeddingClient(proxyResolver, properties);
  }

  @AfterEach
  void tearDown() {
    for (CountDownLatch latch : pendingLatches) {
      latch.countDown();
    }
    pendingLatches.clear();
    if (server != null) {
      server.stop(0);
    }
  }

  @Test
  void openAiSendsBearerFloatFormatReordersOutOfOrderIndicesNormalizesL2AndTogglesDimensions() {
    List<CapturedRequest> captured = new CopyOnWriteArrayList<>();
    server.createContext(
        "/v1/embeddings",
        exchange -> {
          captured.add(capture(exchange));
          Map<?, ?> body = JsonUtils.fromJson(captured.getLast().body(), Map.class);
          List<?> input = (List<?>) body.get("input");
          List<Map<String, Object>> data = new ArrayList<>();
          if (input.size() == 2) {
            // Return out of order: index 1 first, then index 0, unnormalized.
            data.add(Map.of("index", 1, "embedding", rawVector(64, 0.0, 5.0, 12.0)));
            data.add(Map.of("index", 0, "embedding", rawVector(64, 3.0, 4.0, 0.0)));
          } else {
            data.add(Map.of("index", 0, "embedding", rawVector(64, 3.0, 4.0, 0.0)));
          }
          respondJson(exchange, 200, JsonUtils.toJson(Map.of("data", data)));
        });

    ResolvedEmbeddingConfig withDims = openAiConfig(baseUrl() + "/v1", 64);
    EmbeddingBatchResult batch =
        client.embed(
            withDims,
            List.of("first text", "second text"),
            EmbeddingTaskType.RETRIEVAL_DOCUMENT,
            Duration.ofSeconds(5));

    assertThat(captured).hasSize(1);
    CapturedRequest req1 = captured.getFirst();
    assertThat(req1.method()).isEqualTo("POST");
    assertThat(req1.path()).isEqualTo("/v1/embeddings");
    assertThat(req1.authorization()).isEqualTo("Bearer " + SECRET_KEY);
    Map<?, ?> payload1 = JsonUtils.fromJson(req1.body(), Map.class);
    assertThat(payload1.get("model")).isEqualTo("text-embedding-3-small");
    assertThat(payload1.get("encoding_format")).isEqualTo("float");
    assertThat(payload1.get("dimensions")).isEqualTo(64);
    assertThat(payload1.get("input")).isEqualTo(List.of("first text", "second text"));

    assertThat(batch.dimensions()).isEqualTo(64);
    assertThat(batch.vectors()).hasSize(2);
    // Index 0 was [3, 4, 0, ...] -> normalized [0.6, 0.8, 0, ...]
    assertThat(batch.vectors().get(0)[0]).isCloseTo(0.6f, within(1e-5f));
    assertThat(batch.vectors().get(0)[1]).isCloseTo(0.8f, within(1e-5f));
    assertThat(l2Norm(batch.vectors().get(0))).isCloseTo(1.0d, within(1e-5d));
    // Index 1 was [0, 5, 12, ...] -> normalized [0, 5/13, 12/13, ...]
    assertThat(batch.vectors().get(1)[1]).isCloseTo(5.0f / 13.0f, within(1e-5f));
    assertThat(batch.vectors().get(1)[2]).isCloseTo(12.0f / 13.0f, within(1e-5f));
    assertThat(l2Norm(batch.vectors().get(1))).isCloseTo(1.0d, within(1e-5d));

    // When requestedDimensions is null, payload must omit "dimensions"
    ResolvedEmbeddingConfig withoutDims = openAiConfig(baseUrl() + "/v1", null);
    client.embed(
        withoutDims, List.of("single"), EmbeddingTaskType.RETRIEVAL_QUERY, Duration.ofSeconds(5));
    Map<?, ?> payload2 = JsonUtils.fromJson(captured.get(1).body(), Map.class);
    assertThat(payload2.containsKey("dimensions")).isFalse();

    // Official OpenAI (api.openai.com) with useProxy=true forwards through /proxy?url=...
    server.createContext(
        "/proxy",
        exchange -> {
          captured.add(capture(exchange));
          respondJson(
              exchange,
              200,
              JsonUtils.toJson(
                  Map.of(
                      "data",
                      List.of(Map.of("index", 0, "embedding", rawVector(64, 3.0, 4.0, 0.0))))));
        });
    when(proxyResolver.resolve(OWNER_ID))
        .thenReturn(Optional.of(new OutboundProxyConfig(baseUrl(), PROXY_TOKEN)));
    ResolvedEmbeddingConfig proxiedOpenAi = openAiConfig("https://api.openai.com/v1", true, null);
    EmbeddingBatchResult proxiedResult =
        client.embed(
            proxiedOpenAi,
            List.of("proxied openai"),
            EmbeddingTaskType.RETRIEVAL_QUERY,
            Duration.ofSeconds(5));
    assertThat(proxiedResult.dimensions()).isEqualTo(64);
    CapturedRequest proxiedReq = captured.get(2);
    assertThat(proxiedReq.path()).isEqualTo("/proxy");
    assertThat(proxiedReq.rawQuery())
        .isEqualTo("url=https%3A%2F%2Fapi.openai.com%2Fv1%2Fembeddings");
    assertThat(proxiedReq.proxyAuthorization()).isEqualTo("Bearer " + PROXY_TOKEN);
    assertThat(proxiedReq.authorization()).isEqualTo("Bearer " + SECRET_KEY);

    // Non-OpenAI compatible host with useProxy=true fails closed.
    ResolvedEmbeddingConfig proxiedOpenRouter =
        openAiConfig("https://openrouter.ai/api/v1", true, null);
    assertCallFailsSafely(
        proxiedOpenRouter, List.of("blocked"), Duration.ofSeconds(5), "invalid_endpoint");
  }

  @Test
  void
      geminiSingleAndBatchEndpointsSendApiKeyTaskTypeOutputDimensionalityAndSupportOutboundProxy() {
    List<CapturedRequest> captured = new CopyOnWriteArrayList<>();
    server.createContext(
        "/v1beta/models/gemini-embedding-001:embedContent",
        exchange -> {
          captured.add(capture(exchange));
          String response =
              JsonUtils.toJson(Map.of("embedding", Map.of("values", rawVector(64, 3.0, 4.0, 0.0))));
          respondJson(exchange, 200, response);
        });
    server.createContext(
        "/v1beta/models/gemini-embedding-001:batchEmbedContents",
        exchange -> {
          captured.add(capture(exchange));
          String response =
              JsonUtils.toJson(
                  Map.of(
                      "embeddings",
                      List.of(
                          Map.of("values", rawVector(64, 3.0, 4.0, 0.0)),
                          Map.of("values", rawVector(64, 0.0, 5.0, 12.0)))));
          respondJson(exchange, 200, response);
        });
    server.createContext(
        "/proxy",
        exchange -> {
          captured.add(capture(exchange));
          String response =
              JsonUtils.toJson(Map.of("embedding", Map.of("values", rawVector(64, 6.0, 8.0, 0.0))));
          respondJson(exchange, 200, response);
        });

    // 1. Single :embedContent with RETRIEVAL_QUERY & outputDimensionality
    ResolvedEmbeddingConfig singleCfg = geminiConfig(baseUrl(), false, 64);
    EmbeddingBatchResult singleResult =
        client.embed(
            singleCfg,
            List.of("find redis deadlock"),
            EmbeddingTaskType.RETRIEVAL_QUERY,
            Duration.ofSeconds(5));
    assertThat(singleResult.dimensions()).isEqualTo(64);
    assertThat(singleResult.vectors()).hasSize(1);
    assertThat(singleResult.vectors().getFirst()[0]).isCloseTo(0.6f, within(1e-5f));

    CapturedRequest singleReq = captured.get(0);
    assertThat(singleReq.path()).isEqualTo("/v1beta/models/gemini-embedding-001:embedContent");
    assertThat(singleReq.googApiKey()).isEqualTo(SECRET_KEY);
    Map<?, ?> singlePayload = JsonUtils.fromJson(singleReq.body(), Map.class);
    assertThat(singlePayload.get("model")).isEqualTo("models/gemini-embedding-001");
    assertThat(singlePayload.get("taskType")).isEqualTo("RETRIEVAL_QUERY");
    assertThat(singlePayload.get("outputDimensionality")).isEqualTo(64);

    // 2. Batch :batchEmbedContents with RETRIEVAL_DOCUMENT
    EmbeddingBatchResult batchResult =
        client.embed(
            singleCfg,
            List.of("doc one", "doc two"),
            EmbeddingTaskType.RETRIEVAL_DOCUMENT,
            Duration.ofSeconds(5));
    assertThat(batchResult.dimensions()).isEqualTo(64);
    assertThat(batchResult.vectors()).hasSize(2);
    assertThat(batchResult.vectors().get(1)[2]).isCloseTo(12.0f / 13.0f, within(1e-5f));

    CapturedRequest batchReq = captured.get(1);
    assertThat(batchReq.path()).isEqualTo("/v1beta/models/gemini-embedding-001:batchEmbedContents");
    assertThat(batchReq.googApiKey()).isEqualTo(SECRET_KEY);
    Map<?, ?> batchPayload = JsonUtils.fromJson(batchReq.body(), Map.class);
    List<?> subRequests = (List<?>) batchPayload.get("requests");
    assertThat(subRequests).hasSize(2);
    Map<?, ?> firstSub = (Map<?, ?>) subRequests.getFirst();
    assertThat(firstSub.get("taskType")).isEqualTo("RETRIEVAL_DOCUMENT");
    assertThat(firstSub.get("outputDimensionality")).isEqualTo(64);

    // 3. Gemini with useProxy=true forwards through OutboundProxyConfig (/proxy?url=... + header)
    when(proxyResolver.resolve(OWNER_ID))
        .thenReturn(Optional.of(new OutboundProxyConfig(baseUrl(), PROXY_TOKEN)));
    ResolvedEmbeddingConfig proxiedCfg =
        geminiConfig("https://generativelanguage.googleapis.com", true, null);
    EmbeddingBatchResult proxiedResult =
        client.embed(
            proxiedCfg,
            List.of("proxied query"),
            EmbeddingTaskType.RETRIEVAL_QUERY,
            Duration.ofSeconds(5));
    assertThat(proxiedResult.dimensions()).isEqualTo(64);
    assertThat(proxiedResult.vectors().getFirst()[0]).isCloseTo(0.6f, within(1e-5f));

    CapturedRequest proxiedReq = captured.get(2);
    assertThat(proxiedReq.path()).isEqualTo("/proxy");
    assertThat(proxiedReq.rawQuery())
        .startsWith(
            "url=https%3A%2F%2Fgenerativelanguage.googleapis.com%2Fv1beta%2Fmodels%2Fgemini-embedding-001%3AembedContent");
    assertThat(proxiedReq.proxyAuthorization()).isEqualTo("Bearer " + PROXY_TOKEN);
    assertThat(proxiedReq.googApiKey()).isEqualTo(SECRET_KEY);
    Map<?, ?> proxiedPayload = JsonUtils.fromJson(proxiedReq.body(), Map.class);
    assertThat(proxiedPayload.containsKey("outputDimensionality")).isFalse();
  }

  @Test
  void rejectsInvalidVectorsUpstream500AndTimeoutsWithoutLeakingApiKey() {
    // 1. Vector containing NaN (string token & non-standard bare NaN)
    server.createContext(
        "/nan-string/embeddings",
        exchange ->
            respondJson(
                exchange,
                200,
                "{\"data\":[{\"index\":0,\"embedding\":[\"NaN\"," + repeatZeros(63) + "]}]}"));
    assertCallFailsSafely(
        openAiConfig(baseUrl() + "/nan-string", null),
        List.of("ping"),
        Duration.ofSeconds(5),
        "invalid_response");

    server.createContext(
        "/nan-bare/embeddings",
        exchange ->
            respondJson(
                exchange,
                200,
                "{\"data\":[{\"index\":0,\"embedding\":[NaN," + repeatZeros(63) + "]}]}"));
    assertCallFailsSafely(
        openAiConfig(baseUrl() + "/nan-bare", null),
        List.of("ping"),
        Duration.ofSeconds(5),
        "invalid_response");

    // Direct EmbeddingVectors guards for Float.NaN and dim < 64
    float[] nanVec = new float[64];
    nanVec[0] = Float.NaN;
    assertThatThrownBy(() -> EmbeddingVectors.normalizeL2(nanVec))
        .isInstanceOf(EmbeddingCallException.class)
        .extracting("errorCode")
        .isEqualTo("invalid_response");
    assertThatThrownBy(() -> EmbeddingVectors.normalizeL2(new float[32]))
        .isInstanceOf(EmbeddingCallException.class)
        .extracting("errorCode")
        .isEqualTo("invalid_response");

    // 2. Vector dimension < 64
    server.createContext(
        "/short-dim/embeddings",
        exchange ->
            respondJson(
                exchange,
                200,
                JsonUtils.toJson(
                    Map.of(
                        "data",
                        List.of(Map.of("index", 0, "embedding", rawVector(32, 1.0, 2.0, 3.0)))))));
    assertCallFailsSafely(
        openAiConfig(baseUrl() + "/short-dim", null),
        List.of("ping"),
        Duration.ofSeconds(5),
        "invalid_response");

    // 3. Mismatched vector count (requested 2, returned 1)
    server.createContext(
        "/mismatch-count/embeddings",
        exchange ->
            respondJson(
                exchange,
                200,
                JsonUtils.toJson(
                    Map.of(
                        "data",
                        List.of(Map.of("index", 0, "embedding", rawVector(64, 3.0, 4.0, 0.0)))))));
    assertCallFailsSafely(
        openAiConfig(baseUrl() + "/mismatch-count", null),
        List.of("one", "two"),
        Duration.ofSeconds(5),
        "invalid_response");

    // 4. Upstream HTTP 500 that echoes API key in response body
    server.createContext(
        "/err-500/embeddings",
        exchange ->
            respondJson(
                exchange, 500, "{\"error\":\"internal failure for key " + SECRET_KEY + "\"}"));
    assertCallFailsSafely(
        openAiConfig(baseUrl() + "/err-500", null),
        List.of("ping"),
        Duration.ofSeconds(5),
        "upstream_error");

    // 5. Upstream timeout
    CountDownLatch slowLatch = new CountDownLatch(1);
    pendingLatches.add(slowLatch);
    server.createContext(
        "/slow/embeddings",
        exchange -> {
          try {
            slowLatch.await(10, TimeUnit.SECONDS);
          } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
          }
          respondJson(
              exchange,
              200,
              JsonUtils.toJson(
                  Map.of(
                      "data",
                      List.of(Map.of("index", 0, "embedding", rawVector(64, 3.0, 4.0, 0.0))))));
        });
    assertCallFailsSafely(
        openAiConfig(baseUrl() + "/slow", null),
        List.of("ping"),
        Duration.ofMillis(200),
        "timeout");
  }

  @Test
  void embedQueriesCachedCachesRepeatedQueriesAndReturnsEmptyOnFailureOrTimeout() {
    AtomicInteger calls = new AtomicInteger();
    server.createContext(
        "/cached/embeddings",
        exchange -> {
          calls.incrementAndGet();
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          Map<?, ?> payload = JsonUtils.fromJson(body, Map.class);
          List<?> inputs = (List<?>) payload.get("input");
          List<Map<String, Object>> data = new ArrayList<>();
          for (int i = 0; i < inputs.size(); i++) {
            double marker = "alpha".equals(inputs.get(i)) ? 3.0 : 5.0;
            data.add(Map.of("index", i, "embedding", rawVector(64, marker, 4.0, 0.0)));
          }
          respondJson(exchange, 200, JsonUtils.toJson(Map.of("data", data)));
        });

    ResolvedEmbeddingConfig cachedCfg = openAiConfig(baseUrl() + "/cached", 64);
    Optional<EmbeddingBatchResult> first =
        client.embedQueriesCached(OWNER_ID, cachedCfg, List.of("alpha", "beta"));
    assertThat(first).isPresent();
    assertThat(first.get().vectors()).hasSize(2);
    assertThat(calls.get()).isEqualTo(1);

    // Identical query set must be served completely from cache
    Optional<EmbeddingBatchResult> second =
        client.embedQueriesCached(OWNER_ID, cachedCfg, List.of("alpha", "beta"));
    assertThat(second).isPresent();
    assertThat(calls.get()).isEqualTo(1);
    assertThat(second.get().vectors().get(0)).containsExactly(first.get().vectors().get(0));
    assertThat(second.get().vectors().get(1)).containsExactly(first.get().vectors().get(1));

    // Partial hit fetches only missing query
    Optional<EmbeddingBatchResult> third =
        client.embedQueriesCached(OWNER_ID, cachedCfg, List.of("beta", "gamma"));
    assertThat(third).isPresent();
    assertThat(calls.get()).isEqualTo(2);

    // Upstream failure degrades gracefully to Optional.empty()
    server.createContext(
        "/cache-fail/embeddings", exchange -> respondJson(exchange, 500, "{\"error\":\"boom\"}"));
    ResolvedEmbeddingConfig failCfg = openAiConfig(baseUrl() + "/cache-fail", 64);
    assertThat(client.embedQueriesCached(OWNER_ID, failCfg, List.of("alpha"))).isEmpty();

    // Upstream timeout (exceeding 5s QUERY_TIMEOUT) degrades gracefully to Optional.empty()
    CountDownLatch timeoutLatch = new CountDownLatch(1);
    pendingLatches.add(timeoutLatch);
    server.createContext(
        "/cache-timeout/embeddings",
        exchange -> {
          try {
            timeoutLatch.await(15, TimeUnit.SECONDS);
          } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
          }
          respondJson(
              exchange,
              200,
              JsonUtils.toJson(
                  Map.of(
                      "data",
                      List.of(Map.of("index", 0, "embedding", rawVector(64, 3.0, 4.0, 0.0))))));
        });
    ResolvedEmbeddingConfig timeoutCfg = openAiConfig(baseUrl() + "/cache-timeout", 64);
    assertThat(client.embedQueriesCached(OWNER_ID, timeoutCfg, List.of("slow query"))).isEmpty();
  }

  private void assertCallFailsSafely(
      ResolvedEmbeddingConfig config, List<String> texts, Duration timeout, String expectedCode) {
    assertThatThrownBy(
            () -> client.embed(config, texts, EmbeddingTaskType.RETRIEVAL_QUERY, timeout))
        .isInstanceOf(EmbeddingCallException.class)
        .satisfies(
            error -> {
              EmbeddingCallException callError = (EmbeddingCallException) error;
              assertThat(callError.errorCode()).isEqualTo(expectedCode);
              assertThat(callError.getMessage()).isEqualTo(expectedCode).doesNotContain(SECRET_KEY);
              if (callError.getCause() != null && callError.getCause().getMessage() != null) {
                assertThat(callError.getCause().getMessage()).doesNotContain(SECRET_KEY);
              }
            });
  }

  private ResolvedEmbeddingConfig openAiConfig(String baseUrl, Integer dimensions) {
    return openAiConfig(baseUrl, false, dimensions);
  }

  private ResolvedEmbeddingConfig openAiConfig(
      String baseUrl, boolean useProxy, Integer dimensions) {
    return ResolvedEmbeddingConfig.builder()
        .ownerId(OWNER_ID)
        .providerId(PROVIDER_ID)
        .providerName("Local OpenAI")
        .apiStyle(EmbeddingApiStyle.OPENAI)
        .baseUrl(baseUrl)
        .apiKey(SECRET_KEY)
        .useProxy(useProxy)
        .modelName("text-embedding-3-small")
        .requestedDimensions(dimensions)
        .build();
  }

  private ResolvedEmbeddingConfig geminiConfig(
      String baseUrl, boolean useProxy, Integer dimensions) {
    return ResolvedEmbeddingConfig.builder()
        .ownerId(OWNER_ID)
        .providerId(PROVIDER_ID)
        .providerName("Local Gemini")
        .apiStyle(EmbeddingApiStyle.GEMINI)
        .baseUrl(baseUrl)
        .apiKey(SECRET_KEY)
        .useProxy(useProxy)
        .modelName("gemini-embedding-001")
        .requestedDimensions(dimensions)
        .build();
  }

  private String baseUrl() {
    return "http://127.0.0.1:" + server.getAddress().getPort();
  }

  private static List<Double> rawVector(int size, double v0, double v1, double v2) {
    List<Double> values = new ArrayList<>(size);
    for (int i = 0; i < size; i++) {
      if (i == 0) {
        values.add(v0);
      } else if (i == 1) {
        values.add(v1);
      } else if (i == 2) {
        values.add(v2);
      } else {
        values.add(0.0);
      }
    }
    return values;
  }

  private static String repeatZeros(int count) {
    StringBuilder builder = new StringBuilder();
    for (int i = 0; i < count; i++) {
      if (i > 0) {
        builder.append(',');
      }
      builder.append("0.0");
    }
    return builder.toString();
  }

  private static double l2Norm(float[] vector) {
    double sum = 0.0;
    for (float v : vector) {
      sum += (double) v * (double) v;
    }
    return Math.sqrt(sum);
  }

  private static CapturedRequest capture(HttpExchange exchange) throws IOException {
    URI uri = exchange.getRequestURI();
    String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    return new CapturedRequest(
        exchange.getRequestMethod(),
        uri.getRawPath(),
        uri.getRawQuery(),
        exchange.getRequestHeaders().getFirst("Authorization"),
        exchange.getRequestHeaders().getFirst("x-goog-api-key"),
        exchange.getRequestHeaders().getFirst(OutboundProxyConfig.PROXY_AUTH_HEADER),
        body);
  }

  private static void respondJson(HttpExchange exchange, int status, String json)
      throws IOException {
    byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
    exchange.sendResponseHeaders(status, bytes.length);
    try (OutputStream out = exchange.getResponseBody()) {
      out.write(bytes);
    }
  }

  private record CapturedRequest(
      String method,
      String path,
      String rawQuery,
      String authorization,
      String googApiKey,
      String proxyAuthorization,
      String body) {}
}
