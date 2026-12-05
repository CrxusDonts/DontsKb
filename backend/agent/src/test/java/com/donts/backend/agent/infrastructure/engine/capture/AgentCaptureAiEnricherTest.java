package com.donts.backend.agent.infrastructure.engine.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.model.dto.ModelCatalogHead;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureModelRunner.ModelResolution;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureWebLookup.ActiveLookup;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentOutcome;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentResult;
import com.donts.backend.capture.api.CaptureAiEnricher.ImageSample;
import com.donts.backend.capture.api.CaptureAiEnricher.SummaryBasis;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class AgentCaptureAiEnricherTest {
  private static final String OWNER = "owner-1";
  private static final String PROFILE_ID = "profile-1";
  private static final String VERSION_ID = "version-1";
  private static final String API_KEY = "synthetic-enricher-secret-key";

  @Test
  void returnsSkippedWhenNoDefaultModelOrDisabledOrEmptyRequest() {
    ModelProfileStore store = mock(ModelProfileStore.class);
    ModelCredentials credentials = mock(ModelCredentials.class);
    AgentCaptureAiEnricher enricher = newEnricher(store, credentials);

    EnrichmentRequest textRequest =
        EnrichmentRequest.builder()
            .ownerId(OWNER)
            .captureId("cap-1")
            .kind("note")
            .rawText("一段待总结的笔记")
            .build();

    when(store.head(OWNER)).thenReturn(new ModelCatalogHead(null, null));
    assertThat(enricher.enrich(textRequest).outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);

    when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
    when(store.find(OWNER, PROFILE_ID))
        .thenReturn(Optional.of(profile(false, false, "https://example.invalid/v1", null)));
    assertThat(enricher.enrich(textRequest).outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);

    when(store.find(OWNER, PROFILE_ID))
        .thenReturn(Optional.of(profile(true, true, "https://example.invalid/v1", null)));
    assertThat(enricher.enrich(textRequest).outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);

    when(store.find(OWNER, PROFILE_ID))
        .thenReturn(Optional.of(profile(true, false, "https://example.invalid/v1", null)));
    when(store.configuration(OWNER, VERSION_ID))
        .thenReturn(Optional.of(config("https://example.invalid/v1", false)));
    assertThat(enricher.enrich(textRequest).outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);

    EnrichmentRequest emptyRequest =
        EnrichmentRequest.builder().ownerId(OWNER).captureId("cap-empty").kind("note").build();
    assertThat(enricher.enrich(emptyRequest).outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);

    verifyNoInteractions(credentials);
  }

  @Test
  void enrichesLinkSnapshotWithPromptContextAndCapsAtFiveTags() throws Exception {
    List<String> authHeaders = new CopyOnWriteArrayList<>();
    List<Map<?, ?>> requests = new CopyOnWriteArrayList<>();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          authHeaders.add(exchange.getRequestHeaders().getFirst("Authorization"));
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          requests.add(JsonUtils.fromJson(body, Map.class));
          String jsonOutput =
              JsonUtils.toJson(
                  Map.of(
                      "summary",
                      "文章系统讲解了 Java 虚拟线程调度机制与固定锁问题。",
                      "imageCaption",
                      "不应输出的文本幻觉",
                      "tags",
                      List.of("Java", "java", "并发编程", "虚拟线程", "后端", "架构", "多余标签")));
          // 故意不发送图片却让模型尝试填写 imageCaption，验证服务端会将其规整为 null。
          writeSseTextResponse(exchange, jsonOutput);
        });
    server.start();
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      AgentCaptureAiEnricher enricher = enricherFor(endpoint, null);

      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-link")
              .kind("link")
              .title("虚拟线程实践")
              .rawText("重点关注 pinning 规避方案")
              .sourceUrl("https://example.com/vt")
              .snapshotTitle("Java 25 虚拟线程深度解析")
              .snapshotSiteName("Example Engineering")
              .snapshotMarkdown("正文内容。".repeat(6000))
              .entries(List.of("第一条追记：JDK 24 已优化 synchronized", "第二条追记：压测待补充"))
              .existingTagNames(List.of("Java", "架构", "数据库"))
              .build();

      EnrichmentResult result = enricher.enrich(request);

      assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(result.summary()).isEqualTo("文章系统讲解了 Java 虚拟线程调度机制与固定锁问题。");
      assertThat(result.imageCaption()).isNull();
      assertThat(result.tags()).containsExactly("Java", "并发编程", "虚拟线程", "后端", "架构");
      assertThat(result.modelName()).isEqualTo("synthetic-model");

      assertThat(authHeaders).containsExactly("Bearer " + API_KEY);
      assertThat(requests).hasSize(1);
      Map<?, ?> sent = requests.getFirst();
      assertThat(sent.get("store")).isEqualTo(false);
      assertThat(sent.get("stream")).isEqualTo(true);
      assertThat(((Number) sent.get("temperature")).doubleValue()).isEqualTo(0.2);
      String sentText = JsonUtils.toJson(sent);
      assertThat(sentText).doesNotContain(API_KEY);
      assertThat(sentText)
          .contains(
              "虚拟线程实践",
              "https://example.com/vt",
              "Java 25 虚拟线程深度解析",
              "Example Engineering",
              "JDK 24 已优化 synchronized",
              "数据库");
      assertThat(sentText.length()).isLessThan(26_000);
    } finally {
      server.stop(0);
    }
  }

  @Test
  void sendsMultimodalImagesAndFallsBackToTextOnlyWhenVisionUnsupported() throws Exception {
    byte[] png = samplePngBytes();
    List<String> requestBodies = new CopyOnWriteArrayList<>();
    AtomicInteger mode = new AtomicInteger(0);
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          requestBodies.add(body);
          if (mode.get() == 0) {
            String output =
                JsonUtils.toJson(
                    Map.of(
                        "summary", "接口错误监控截图记录了网关 502 峰值。",
                        "imageCaption", "监控面板显示 14:20 出现 502 Bad Gateway 告警。",
                        "tags", List.of("监控", "网关")));
            writeSseTextResponse(exchange, output);
            return;
          }
          if (body.contains("input_image")) {
            byte[] err =
                JsonUtils.toJson(
                        Map.of(
                            "error",
                            Map.of(
                                "message", "This model does not support image inputs.",
                                "type", "invalid_request_error",
                                "code", "invalid_request_error")))
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(400, err.length);
            exchange.getResponseBody().write(err);
            exchange.close();
            return;
          }
          String fallbackOutput =
              JsonUtils.toJson(
                  Map.of(
                      "summary", "仅根据文本整理的网关故障排查备忘。",
                      "imageCaption", "不应保留的图片说明",
                      "tags", List.of("排障")));
          writeSseTextResponse(exchange, fallbackOutput);
        });
    server.start();
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      AgentCaptureAiEnricher enricher = enricherFor(endpoint, null);

      EnrichmentRequest mixedRequest =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-img-1")
              .kind("image")
              .rawText("网关 502 告警排查截图")
              .images(List.of(new ImageSample("image/png", png, 4, 4)))
              .build();

      EnrichmentResult visionResult = enricher.enrich(mixedRequest);
      assertThat(visionResult.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(visionResult.summary()).isEqualTo("接口错误监控截图记录了网关 502 峰值。");
      assertThat(visionResult.imageCaption()).isEqualTo("监控面板显示 14:20 出现 502 Bad Gateway 告警。");
      assertThat(visionResult.tags()).containsExactly("监控", "网关");
      assertThat(requestBodies.getFirst()).contains("input_image", "data:image/png;base64,");

      // 切换为拒绝图片输入的纯文本模型：带文本的卡片应优雅降级为纯文本重跑一次。
      requestBodies.clear();
      mode.set(1);
      EnrichmentResult fallbackResult = enricher.enrich(mixedRequest);
      assertThat(requestBodies).hasSize(2);
      assertThat(requestBodies.get(0)).contains("input_image");
      assertThat(requestBodies.get(1)).doesNotContain("input_image");
      assertThat(fallbackResult.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(fallbackResult.summary()).isEqualTo("仅根据文本整理的网关故障排查备忘。");
      assertThat(fallbackResult.imageCaption()).isNull();
      assertThat(fallbackResult.tags()).containsExactly("排障");

      // 纯图片且无任何文本上下文时，不可降级，应返回受控错误码。
      requestBodies.clear();
      EnrichmentRequest imageOnly =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-img-only")
              .kind("image")
              .rawText("")
              .images(List.of(new ImageSample("image/png", png, 4, 4)))
              .build();
      EnrichmentResult unsupportedResult = enricher.enrich(imageOnly);
      assertThat(requestBodies).hasSize(1);
      assertThat(unsupportedResult.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(unsupportedResult.errorCode()).isEqualTo("vision_unsupported");

      requestBodies.clear();
      mode.set(0);
      EnrichmentResult imageResult = enricher.enrich(imageOnly);
      assertThat(imageResult.basis()).isEqualTo(SummaryBasis.IMAGE);
      assertThat(requestBodies.getFirst()).contains("input_image");

      // 当模型配置显式声明 supportsVision=false 时：纯图片跳过，图文混排直接仅发文本。
      AgentCaptureAiEnricher noVisionEnricher = enricherFor(endpoint, false);
      requestBodies.clear();
      assertThat(noVisionEnricher.enrich(imageOnly).outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);
      assertThat(requestBodies).isEmpty();

      EnrichmentResult textOnlyDirect = noVisionEnricher.enrich(mixedRequest);
      assertThat(requestBodies).hasSize(1);
      assertThat(requestBodies.getFirst()).doesNotContain("input_image");
      assertThat(textOnlyDirect.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(textOnlyDirect.imageCaption()).isNull();
    } finally {
      server.stop(0);
    }
  }

  @Test
  void parsesMarkdownFencedJsonAndHandlesControlledFailuresWithoutSecretLeak() throws Exception {
    AtomicInteger scenario = new AtomicInteger(0);
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          switch (scenario.get()) {
            case 0 ->
                writeSseTextResponse(
                    exchange,
                    """
                    以下是整理结果：
                    ```json
                    {
                      "summary": "代码块包裹的结构化摘要",
                      "imageCaption": "null",
                      "tags": ["#后端", "后端", "PostgreSQL", "索引优化"]
                    }
                    ```
                    """);
            case 1 -> {
              byte[] body =
                  ("{\"error\":{\"message\":\"upstream failed with key " + API_KEY + "\"}}")
                      .getBytes(StandardCharsets.UTF_8);
              exchange.getResponseHeaders().set("Content-Type", "application/json");
              exchange.sendResponseHeaders(500, body.length);
              exchange.getResponseBody().write(body);
              exchange.close();
            }
            case 2 -> {
              byte[] body =
                  "{\"error\":{\"message\":\"unauthorized\"}}".getBytes(StandardCharsets.UTF_8);
              exchange.getResponseHeaders().set("Content-Type", "application/json");
              exchange.sendResponseHeaders(401, body.length);
              exchange.getResponseBody().write(body);
              exchange.close();
            }
            case 3 ->
                writeSseTextResponse(
                    exchange, "{\"summary\":null,\"imageCaption\":null,\"tags\":[]}");
            default -> writeSseTextResponse(exchange, "无法按 JSON 输出的自由文本");
          }
        });
    server.start();
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      AgentCaptureAiEnricher enricher = enricherFor(endpoint, null);

      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-parse")
              .kind("note")
              .rawText("PostgreSQL GIN 索引笔记")
              .build();

      EnrichmentResult fenced = enricher.enrich(request);
      assertThat(fenced.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(fenced.summary()).isEqualTo("代码块包裹的结构化摘要");
      assertThat(fenced.imageCaption()).isNull();
      assertThat(fenced.tags()).containsExactly("后端", "PostgreSQL", "索引优化");

      scenario.set(1);
      EnrichmentResult serverFailure = enricher.enrich(request);
      assertThat(serverFailure.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(serverFailure.errorCode()).isEqualTo("model_request_failed");
      assertThat(serverFailure.toString()).doesNotContain(API_KEY);

      scenario.set(2);
      EnrichmentResult authFailure = enricher.enrich(request);
      assertThat(authFailure.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(authFailure.errorCode()).isEqualTo("model_auth_failed");

      scenario.set(3);
      EnrichmentResult emptyOutputFailure = enricher.enrich(request);
      assertThat(emptyOutputFailure.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(emptyOutputFailure.errorCode()).isEqualTo("empty_model_output");

      scenario.set(4);
      EnrichmentResult parseFailure = enricher.enrich(request);
      assertThat(parseFailure.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(parseFailure.errorCode()).isEqualTo("invalid_model_output");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void returnsControlledFailureWhenCredentialDecryptionThrows() {
    ModelProfileStore store = mock(ModelProfileStore.class);
    ModelCredentials credentials = mock(ModelCredentials.class);
    when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
    when(store.find(OWNER, PROFILE_ID))
        .thenReturn(Optional.of(profile(true, false, "https://example.invalid/v1", null)));
    when(store.configuration(OWNER, VERSION_ID))
        .thenReturn(Optional.of(config("https://example.invalid/v1", true)));
    when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text"))
        .thenThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));

    AgentCaptureAiEnricher enricher = newEnricher(store, credentials);
    EnrichmentRequest request =
        EnrichmentRequest.builder()
            .ownerId(OWNER)
            .captureId("cap-cred")
            .kind("note")
            .rawText("测试文本")
            .build();

    EnrichmentResult result = enricher.enrich(request);
    assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
    assertThat(result.errorCode()).isEqualTo("model_credential_unavailable");
  }

  @Test
  void retriesWithoutTemperatureWhenReasoningModelRejectsTemperatureParameter() throws Exception {
    List<Map<?, ?>> requests = new CopyOnWriteArrayList<>();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          Map<?, ?> parsed = JsonUtils.fromJson(body, Map.class);
          requests.add(parsed);
          if (parsed.containsKey("temperature")) {
            byte[] err =
                JsonUtils.toJson(
                        Map.of(
                            "error",
                            Map.of(
                                "message",
                                "Unsupported parameter: 'temperature' is not supported with this model.",
                                "param",
                                "temperature",
                                "type",
                                "invalid_request_error")))
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(400, err.length);
            exchange.getResponseBody().write(err);
            exchange.close();
            return;
          }
          writeSseTextResponse(
              exchange, "{\"summary\":\"推理模型摘要\",\"imageCaption\":null,\"tags\":[\"推理\"]}");
        });
    server.start();
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      AgentCaptureAiEnricher enricher = enricherFor(endpoint, null);
      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-temp")
              .kind("note")
              .rawText("测试温度回退")
              .build();

      EnrichmentResult result = enricher.enrich(request);
      assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(result.summary()).isEqualTo("推理模型摘要");
      assertThat(result.tags()).containsExactly("推理");
      assertThat(requests).hasSize(2);
      assertThat(requests.get(0).containsKey("temperature")).isTrue();
      assertThat(requests.get(1).containsKey("temperature")).isFalse();
    } finally {
      server.stop(0);
    }
  }

  private static AgentCaptureAiEnricher newEnricher(
      ModelProfileStore store, ModelCredentials credentials) {
    return new AgentCaptureAiEnricher(
        store, credentials, emptyProvider(), emptyProvider(), AgentTracer.noop());
  }

  private static <T> ObjectProvider<T> emptyProvider() {
    return unavailableProvider();
  }

  private static <T> ObjectProvider<T> unavailableProvider() {
    @SuppressWarnings("unchecked")
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(null);
    return provider;
  }

  private static <T> ObjectProvider<T> providerOf(T instance) {
    @SuppressWarnings("unchecked")
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }

  private static AgentCaptureAiEnricher enricherFor(String baseUrl, Boolean supportsVision) {
    ModelProfileStore store = mock(ModelProfileStore.class);
    ModelCredentials credentials = mock(ModelCredentials.class);
    when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
    when(store.find(OWNER, PROFILE_ID))
        .thenReturn(Optional.of(profile(true, false, baseUrl, supportsVision)));
    when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
    when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);
    return newEnricher(store, credentials);
  }

  private static ModelProfileView profile(
      boolean enabled, boolean archived, String baseUrl, Boolean supportsVision) {
    return ModelProfileView.builder()
        .id(PROFILE_ID)
        .revision(1L)
        .configurationVersionId(VERSION_ID)
        .name("默认模型")
        .modelName("synthetic-model")
        .enabled(enabled)
        .archived(archived)
        .reasoningSummary(false)
        .options(ModelExecutionOptions.defaults())
        .supportedEfforts(Set.of())
        .supportsVision(supportsVision)
        .build();
  }

  private static ModelConfiguration config(String baseUrl, boolean enabled) {
    return ModelConfiguration.builder()
        .apiStyle("responses")
        .id(VERSION_ID)
        .ownerId(OWNER)
        .revision(1L)
        .baseUrl(baseUrl)
        .modelName("synthetic-model")
        .enabled(enabled)
        .credential("cipher-text")
        .credentialBinding(VERSION_ID)
        .reasoningSummary(false)
        .build();
  }

  private static void writeSseTextResponse(
      com.sun.net.httpserver.HttpExchange exchange, String text) throws IOException {
    int mid = Math.max(1, text.length() / 2);
    String part1 = text.substring(0, mid);
    String part2 = text.substring(mid);
    String delta1 =
        "event: response.output_text.delta\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.output_text.delta",
                    "sequence_number",
                    1,
                    "delta",
                    part1,
                    "item_id",
                    "msg_1",
                    "output_index",
                    0,
                    "content_index",
                    0))
            + "\n\n";
    String delta2 =
        part2.isEmpty()
            ? ""
            : "event: response.output_text.delta\ndata: "
                + JsonUtils.toJson(
                    Map.of(
                        "type",
                        "response.output_text.delta",
                        "sequence_number",
                        2,
                        "delta",
                        part2,
                        "item_id",
                        "msg_1",
                        "output_index",
                        0,
                        "content_index",
                        0))
                + "\n\n";
    String completed =
        "event: response.completed\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.completed",
                    "sequence_number",
                    3,
                    "response",
                    Map.of(
                        "id",
                        "resp_enrich_1",
                        "object",
                        "response",
                        "created_at",
                        1,
                        "status",
                        "completed",
                        "model",
                        "synthetic-model",
                        "output",
                        List.of())))
            + "\n\n";
    byte[] bytes = (delta1 + delta2 + completed).getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
    exchange.sendResponseHeaders(200, bytes.length);
    exchange.getResponseBody().write(bytes);
    exchange.close();
  }

  private static byte[] samplePngBytes() throws IOException {
    BufferedImage image = new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "png", out);
    return out.toByteArray();
  }

  @Test
  void enforcesSharedDeadlineAcrossRetriesAndPropagatesInterruptWithoutConvertingToFailure()
      throws Exception {
    AtomicInteger calls = new AtomicInteger();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          int n = calls.incrementAndGet();
          byte[] body = exchange.getRequestBody().readAllBytes();
          if (n == 1) {
            try {
              Thread.sleep(320L);
            } catch (InterruptedException interrupted) {
              Thread.currentThread().interrupt();
            }
            byte[] err =
                "{\"error\":{\"message\":\"Unsupported parameter: temperature\",\"type\":\"invalid_request_error\"}}"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(400, err.length);
            exchange.getResponseBody().write(err);
            exchange.close();
          } else {
            try {
              Thread.sleep(600L);
            } catch (InterruptedException interrupted) {
              Thread.currentThread().interrupt();
            }
            writeSseTextResponse(
                exchange, "{\"summary\":\"late\",\"imageCaption\":null,\"tags\":[]}");
          }
        });
    server.start();
    try {
      String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      ModelProfileStore store = mock(ModelProfileStore.class);
      ModelCredentials credentials = mock(ModelCredentials.class);
      when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
      when(store.find(OWNER, PROFILE_ID))
          .thenReturn(Optional.of(profile(true, false, baseUrl, false)));
      when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
      when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);

      AgentCaptureAiEnricher deadlineEnricher =
          new AgentCaptureAiEnricher(
              store, credentials, emptyProvider(), emptyProvider(), AgentTracer.noop()) {
            @Override
            java.time.Duration totalDeadline() {
              return java.time.Duration.ofMillis(450);
            }
          };

      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-deadline")
              .kind("note")
              .rawText("共享截止时间测试")
              .build();
      EnrichmentResult timedOut = deadlineEnricher.enrich(request);
      assertThat(timedOut.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(timedOut.errorCode()).isEqualTo("model_timeout");

      // 验证停机中断时传播异常且恢复中断标志，不转为 failed 扣减重试次数。
      Thread.currentThread().interrupt();
      try {
        assertThatThrownBy(() -> deadlineEnricher.enrich(request))
            .isInstanceOf(RuntimeException.class);
        assertThat(Thread.currentThread().isInterrupted()).isTrue();
      } finally {
        Thread.interrupted();
      }
    } finally {
      server.stop(0);
    }
  }

  @Test
  void letsModelInvokeTavilyExtractAndSearchToolsNaturallyForLinkCards() throws Exception {
    AtomicInteger turn = new AtomicInteger(0);
    List<Map<?, ?>> sentRequests = new CopyOnWriteArrayList<>();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          sentRequests.add(JsonUtils.fromJson(body, Map.class));
          int step = turn.incrementAndGet();
          if (step == 1) {
            writeSseToolCallResponse(
                exchange,
                "call_ext_1",
                "tavily_extract",
                "{\"urls\":[\"https://github.com/cathrynlavery/diagram-design\"]}");
            return;
          }
          if (step == 2) {
            writeSseToolCallResponse(
                exchange,
                "call_search_1",
                "tavily_search",
                "{\"query\":\"cathrynlavery/diagram-design github\",\"maxResults\":3}");
            return;
          }
          String output =
              JsonUtils.toJson(
                  Map.of(
                      "summary",
                      "cathrynlavery/diagram-design 是一个专注于系统架构与信息图视觉设计模板的开源仓库。",
                      "imageCaption",
                      "null",
                      "tags",
                      List.of("GitHub", "图表设计", "开源项目")));
          writeSseTextResponse(exchange, output);
        });
    server.start();
    try {
      String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      ModelProfileStore store = mock(ModelProfileStore.class);
      ModelCredentials credentials = mock(ModelCredentials.class);
      when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
      when(store.find(OWNER, PROFILE_ID))
          .thenReturn(Optional.of(profile(true, false, baseUrl, false)));
      when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
      when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);

      ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
      when(toolServices.current(OWNER, ToolServiceProvider.TAVILY))
          .thenReturn(
              Optional.of(
                  new ToolServiceConnection(
                      OWNER,
                      ToolServiceProvider.TAVILY,
                      "tvly-ver-1",
                      "tvly-key",
                      null,
                      false,
                      null)));

      TavilyGateway tavilyGateway = mock(TavilyGateway.class);
      TavilyResponse extractResp = new TavilyResponse(null, "ok", "{\"sources\":[]}");
      TavilyResponse searchResp =
          new TavilyResponse(
              null,
              "ok",
              JsonUtils.toJson(
                  Map.of(
                      "sources",
                      List.of(
                          Map.of(
                              "url",
                              "https://github.com/cathrynlavery/diagram-design",
                              "title",
                              "cathrynlavery/diagram-design",
                              "content",
                              "Visual templates for architecture and system diagrams.")))));
      when(tavilyGateway.execute(eq(OWNER), eq("tvly-ver-1"), any(), any(), any()))
          .thenReturn(extractResp, searchResp);

      AgentCaptureAiEnricher enricher =
          new AgentCaptureAiEnricher(
              store,
              credentials,
              providerOf(toolServices),
              providerOf(tavilyGateway),
              AgentTracer.noop());

      EnrichmentRequest bareLink =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-gh-react")
              .kind("link")
              .title("github.com")
              .rawText("https://github.com/cathrynlavery/diagram-design")
              .sourceUrl("https://github.com/cathrynlavery/diagram-design")
              .snapshotSiteName("github.com")
              .build();

      EnrichmentResult result = enricher.enrich(bareLink);
      assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(result.basis()).isEqualTo(SummaryBasis.WEB_LOOKUP);
      assertThat(result.summary()).contains("diagram-design");
      assertThat(result.tags()).containsExactly("GitHub", "图表设计", "开源项目");

      assertThat(sentRequests).hasSize(3);
      assertThat(sentRequests.get(0).get("store")).isEqualTo(false);
      assertThat(((Number) sentRequests.get(0).get("temperature")).doubleValue()).isEqualTo(0.2);
      String req1Json = JsonUtils.toJson(sentRequests.get(0));
      assertThat(req1Json).contains("tavily_extract", "tavily_search", "禁止上传私有笔记或敏感信息");
      String req3Json = JsonUtils.toJson(sentRequests.get(2));
      assertThat(req3Json)
          .contains(
              "function_call_output", "Visual templates for architecture and system diagrams.");

      ArgumentCaptor<TavilyRequest> captor = ArgumentCaptor.forClass(TavilyRequest.class);
      verify(tavilyGateway, org.mockito.Mockito.times(2))
          .execute(eq(OWNER), eq("tvly-ver-1"), captor.capture(), any(), any());
      List<TavilyRequest> executed = captor.getAllValues();
      assertThat(executed.get(0).operation()).isEqualTo(TavilyOperation.EXTRACT);
      assertThat(executed.get(1).operation()).isEqualTo(TavilyOperation.SEARCH);
      assertThat(executed.get(1).parameters().get("query"))
          .isEqualTo("cathrynlavery/diagram-design github");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void doesNotCallTavilyWhenModelAnswersDirectlyAndFallsBackWhenToolsUnsupported()
      throws Exception {
    AtomicInteger mode = new AtomicInteger(0);
    List<Map<?, ?>> sentRequests = new CopyOnWriteArrayList<>();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          Map<?, ?> parsed = JsonUtils.fromJson(body, Map.class);
          sentRequests.add(parsed);
          if (mode.get() == 1 && parsed.containsKey("tools")) {
            byte[] err =
                JsonUtils.toJson(
                        Map.of(
                            "error",
                            Map.of(
                                "message",
                                "Unsupported parameter: 'tools' is not supported with this model.",
                                "param",
                                "tools",
                                "type",
                                "invalid_request_error")))
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(400, err.length);
            exchange.getResponseBody().write(err);
            exchange.close();
            return;
          }
          writeSseTextResponse(
              exchange, "{\"summary\":\"直接总结笔记要点。\",\"imageCaption\":null,\"tags\":[\"笔记\"]}");
        });
    server.start();
    try {
      String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      ModelProfileStore store = mock(ModelProfileStore.class);
      ModelCredentials credentials = mock(ModelCredentials.class);
      when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
      when(store.find(OWNER, PROFILE_ID))
          .thenReturn(Optional.of(profile(true, false, baseUrl, false)));
      when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
      when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);

      ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
      when(toolServices.current(OWNER, ToolServiceProvider.TAVILY))
          .thenReturn(
              Optional.of(
                  new ToolServiceConnection(
                      OWNER,
                      ToolServiceProvider.TAVILY,
                      "tvly-ver-1",
                      "tvly-key",
                      null,
                      false,
                      null)));
      TavilyGateway tavilyGateway = mock(TavilyGateway.class);

      AgentCaptureAiEnricher enricher =
          new AgentCaptureAiEnricher(
              store,
              credentials,
              providerOf(toolServices),
              providerOf(tavilyGateway),
              AgentTracer.noop());

      // 子场景 A：正文充足时，虽挂载 Tavily 工具但模型单轮直接作答，不产生额外检索开销。
      EnrichmentRequest noteRequest =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-direct-note")
              .kind("note")
              .rawText("这是一段结构清晰的自有笔记内容。")
              .build();
      EnrichmentResult directResult = enricher.enrich(noteRequest);
      assertThat(directResult.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(directResult.basis()).isEqualTo(SummaryBasis.USER_CONTENT);
      assertThat(sentRequests).hasSize(1);
      verifyNoInteractions(tavilyGateway);

      // 子场景 B：模型接口拒绝 tools 参数（HTTP 400）时，自动去掉工具回退直接调用并成功完成。
      sentRequests.clear();
      mode.set(1);
      EnrichmentResult downgradedResult = enricher.enrich(noteRequest);
      assertThat(downgradedResult.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(sentRequests).hasSize(2);
      assertThat(sentRequests.get(0).containsKey("tools")).isTrue();
      assertThat(sentRequests.get(1).containsKey("tools")).isFalse();

      // 子场景 C：未启用 Tavily 时，不挂载工具且系统指令包含禁止元话术约束。
      sentRequests.clear();
      mode.set(0);
      AgentCaptureAiEnricher noTavilyEnricher = newEnricher(store, credentials);
      EnrichmentResult withoutTools = noTavilyEnricher.enrich(noteRequest);
      assertThat(withoutTools.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(sentRequests).hasSize(1);
      assertThat(sentRequests.getFirst().containsKey("tools")).isFalse();
      String reqJson = JsonUtils.toJson(sentRequests.getFirst());
      assertThat(reqJson).doesNotContain("tavily_extract");
      assertThat(reqJson).contains("不拿素材缺失的说明充当摘要");
      sentRequests.clear();
      EnrichmentRequest metadataOnly =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("metadata-only")
              .kind("link")
              .sourceUrl("https://example.com/guide")
              .rawText("https://example.com/guide#contents")
              .snapshotDescription("https://example.com/")
              .entries(List.of("https://example.com/related"))
              .title("Guide")
              .snapshotTitle("Guide")
              .snapshotSiteName("Example")
              .build();
      assertThat(noTavilyEnricher.enrich(metadataOnly).outcome())
          .isEqualTo(EnrichmentOutcome.SKIPPED);
      assertThat(sentRequests).isEmpty();
    } finally {
      server.stop(0);
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"empty", "blank-content", "tool-error", "fallback", "large-content"})
  void onlyAttributesWebEvidenceActuallySentToSuccessfulAttempt(String scenario) throws Exception {
    List<String> requests = new CopyOnWriteArrayList<>();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          requests.add(
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          if (requests.size() == 1) {
            writeSseToolCallResponse(
                exchange,
                "call_lookup",
                "tavily_extract",
                "{\"urls\":[\"https://example.com/guide\"]}");
            return;
          }
          if (requests.size() == 2 && scenario.equals("fallback")) {
            byte[] error =
                """
            {"error":{"message":"Unsupported parameter: 'tools' is not supported with this model.",
            "param":"tools","type":"invalid_request_error"}}
            """
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(400, error.length);
            exchange.getResponseBody().write(error);
            exchange.close();
            return;
          }
          writeSseTextResponse(
              exchange,
              "{\"summary\":\"A generated summary\",\"tags\":[\"guide\"],\"basis\":\"web_lookup\"}");
        });
    server.start();
    try {
      String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      ModelProfileStore store = mock(ModelProfileStore.class);
      ModelCredentials credentials = mock(ModelCredentials.class);
      when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
      when(store.find(OWNER, PROFILE_ID))
          .thenReturn(Optional.of(profile(true, false, baseUrl, false)));
      when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
      when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);
      ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
      when(toolServices.current(OWNER, ToolServiceProvider.TAVILY))
          .thenReturn(
              Optional.of(
                  new ToolServiceConnection(
                      OWNER,
                      ToolServiceProvider.TAVILY,
                      "tvly-ver-1",
                      "tvly-key",
                      null,
                      false,
                      null)));
      TavilyGateway gateway = mock(TavilyGateway.class);
      String content =
          switch (scenario) {
            case "blank-content" -> " ";
            case "large-content" -> "A server-supplied paragraph. ".repeat(700);
            default -> "A server-supplied paragraph.";
          };
      List<Map<String, String>> sources =
          scenario.equals("empty")
              ? List.of()
              : List.of(
                  Map.of("url", "https://example.com/guide", "title", "Guide", "content", content));
      String evidence = JsonUtils.toJson(Map.of("sources", sources));
      when(gateway.execute(eq(OWNER), eq("tvly-ver-1"), any(), any(), any()))
          .thenAnswer(
              _ -> {
                if (scenario.equals("tool-error")) {
                  throw new TavilyCallException("unavailable", false);
                }
                return new TavilyResponse(null, "ok", evidence);
              });
      AgentCaptureAiEnricher enricher =
          new AgentCaptureAiEnricher(
              store,
              credentials,
              providerOf(toolServices),
              providerOf(gateway),
              AgentTracer.noop());
      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-lookup-evidence")
              .kind("link")
              .sourceUrl("https://example.com/guide")
              .snapshotDescription(
                  scenario.equals("fallback") ? "Site-supplied description." : null)
              .build();

      EnrichmentResult result = enricher.enrich(request);

      assertThat(requests.get(1)).contains("function_call_output");
      if (scenario.equals("fallback")) {
        assertThat(requests).hasSize(3);
        assertThat(requests.get(1)).contains("A server-supplied paragraph.");
        assertThat(requests.get(2))
            .contains("Site-supplied description.")
            .doesNotContain("A server-supplied paragraph.");
        assertThat(result.basis()).isEqualTo(SummaryBasis.PAGE_DESCRIPTION);
      } else if (scenario.equals("large-content")) {
        assertThat(requests).hasSize(2);
        assertThat(requests.get(1)).contains("A server-supplied paragraph. ".repeat(300));
        assertThat(result.basis()).isEqualTo(SummaryBasis.WEB_LOOKUP);
      } else {
        assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.SKIPPED);
        assertThat(result.basis()).isNull();
        assertThat(result.summary()).isNull();
      }
    } finally {
      server.stop(0);
    }
  }

  private static void writeSseToolCallResponse(
      com.sun.net.httpserver.HttpExchange exchange,
      String callId,
      String toolName,
      String argumentsJson)
      throws IOException {
    String added =
        "event: response.output_item.added\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.output_item.added",
                    "sequence_number",
                    1,
                    "output_index",
                    0,
                    "item",
                    Map.of(
                        "id",
                        "fc_" + callId,
                        "type",
                        "function_call",
                        "call_id",
                        callId,
                        "name",
                        toolName,
                        "arguments",
                        "")))
            + "\n\n";
    String argsDelta =
        "event: response.function_call_arguments.delta\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.function_call_arguments.delta",
                    "sequence_number",
                    2,
                    "output_index",
                    0,
                    "item_id",
                    "fc_" + callId,
                    "delta",
                    argumentsJson))
            + "\n\n";
    String completed =
        "event: response.completed\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.completed",
                    "sequence_number",
                    3,
                    "response",
                    Map.of(
                        "id",
                        "resp_tool_1",
                        "object",
                        "response",
                        "created_at",
                        1,
                        "status",
                        "completed",
                        "model",
                        "synthetic-model",
                        "output",
                        List.of())))
            + "\n\n";
    byte[] bytes = (added + argsDelta + completed).getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
    exchange.sendResponseHeaders(200, bytes.length);
    exchange.getResponseBody().write(bytes);
    exchange.close();
  }

  @Test
  void stripsUnencryptedThinkingBlocksAcrossMultiTurnToolCalls() throws Exception {
    AtomicInteger turn = new AtomicInteger(0);
    List<String> requestBodies = new CopyOnWriteArrayList<>();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          requestBodies.add(
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          if (turn.incrementAndGet() == 1) {
            writeSseReasoningAndToolCallResponse(
                exchange,
                "call_ext_reasoning",
                "tavily_extract",
                "{\"urls\":[\"https://pi-visualizer-lemon.vercel.app/\"]}");
            return;
          }
          String output =
              JsonUtils.toJson(
                  Map.of(
                      "summary",
                      "Pi Agent Loop 交互式架构可视化教程，拆解双层代理循环与上下文压缩机制。",
                      "imageCaption",
                      "null",
                      "tags",
                      List.of("AI-Agent", "可视化教程")));
          writeSseTextResponse(exchange, output);
        });
    server.start();
    try {
      String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      ModelProfileStore store = mock(ModelProfileStore.class);
      ModelCredentials credentials = mock(ModelCredentials.class);
      when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
      when(store.find(OWNER, PROFILE_ID))
          .thenReturn(Optional.of(profile(true, false, baseUrl, false)));
      when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
      when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);

      ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
      when(toolServices.current(OWNER, ToolServiceProvider.TAVILY))
          .thenReturn(
              Optional.of(
                  new ToolServiceConnection(
                      OWNER,
                      ToolServiceProvider.TAVILY,
                      "tvly-ver-1",
                      "tvly-key",
                      null,
                      false,
                      null)));
      TavilyGateway tavilyGateway = mock(TavilyGateway.class);
      when(tavilyGateway.execute(eq(OWNER), eq("tvly-ver-1"), any(), any(), any()))
          .thenReturn(
              new TavilyResponse(
                  null,
                  "ok",
                  JsonUtils.toJson(
                      Map.of(
                          "sources",
                          List.of(
                              Map.of(
                                  "url",
                                  "https://pi-visualizer-lemon.vercel.app/",
                                  "title",
                                  "Pi Agent Loop — 交互式架构可视化教程",
                                  "content",
                                  "交互式拆解 Pi Coding Agent 的双层 Agent Loop 与非破坏性上下文压缩。"))))));

      AgentCaptureAiEnricher enricher =
          new AgentCaptureAiEnricher(
              store,
              credentials,
              providerOf(toolServices),
              providerOf(tavilyGateway),
              AgentTracer.noop());

      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-pi-viz")
              .kind("link")
              .title("pi-visualizer-lemon.vercel.app")
              .rawText("https://pi-visualizer-lemon.vercel.app/")
              .sourceUrl("https://pi-visualizer-lemon.vercel.app/")
              .snapshotSiteName("pi-visualizer-lemon.vercel.app")
              .build();

      EnrichmentResult result = enricher.enrich(request);
      assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.READY);
      assertThat(result.basis()).isEqualTo(SummaryBasis.WEB_LOOKUP);
      assertThat(result.summary()).contains("Pi Agent Loop");
      assertThat(result.tags()).containsExactly("AI-Agent", "可视化教程");
      assertThat(requestBodies).hasSize(2);
      assertThat(requestBodies.get(1))
          .contains("function_call_output", "双层 Agent Loop")
          .doesNotContain("先提取网页内容再做总结");
    } finally {
      server.stop(0);
    }
  }

  private static void writeSseReasoningAndToolCallResponse(
      com.sun.net.httpserver.HttpExchange exchange,
      String callId,
      String toolName,
      String argumentsJson)
      throws IOException {
    String reasoningSummaryDelta =
        "event: response.reasoning_summary_text.delta\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.reasoning_summary_text.delta",
                    "sequence_number",
                    1,
                    "output_index",
                    0,
                    "summary_index",
                    0,
                    "item_id",
                    "rs_1",
                    "delta",
                    "先提取网页内容再做总结"))
            + "\n\n";
    String reasoningTextDelta =
        "event: response.reasoning_text.delta\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.reasoning_text.delta",
                    "sequence_number",
                    2,
                    "output_index",
                    0,
                    "content_index",
                    0,
                    "item_id",
                    "rs_1",
                    "delta",
                    "调用 tavily_extract 读取网页"))
            + "\n\n";
    String added =
        "event: response.output_item.added\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.output_item.added",
                    "sequence_number",
                    3,
                    "output_index",
                    1,
                    "item",
                    Map.of(
                        "id",
                        "fc_" + callId,
                        "type",
                        "function_call",
                        "call_id",
                        callId,
                        "name",
                        toolName,
                        "arguments",
                        "")))
            + "\n\n";
    String argsDelta =
        "event: response.function_call_arguments.delta\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.function_call_arguments.delta",
                    "sequence_number",
                    4,
                    "output_index",
                    1,
                    "item_id",
                    "fc_" + callId,
                    "delta",
                    argumentsJson))
            + "\n\n";
    String completed =
        "event: response.completed\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.completed",
                    "sequence_number",
                    5,
                    "response",
                    Map.of(
                        "id",
                        "resp_reasoning_tool_1",
                        "object",
                        "response",
                        "created_at",
                        1,
                        "status",
                        "completed",
                        "model",
                        "synthetic-model",
                        "output",
                        List.of())))
            + "\n\n";
    byte[] bytes =
        (reasoningSummaryDelta + reasoningTextDelta + added + argsDelta + completed)
            .getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
    exchange.sendResponseHeaders(200, bytes.length);
    exchange.getResponseBody().write(bytes);
    exchange.close();
  }

  @Test
  void redactsApiKeyInResolvedModelToStringAndMapsRateLimitFailure() throws Exception {
    ModelResolution.Ready ready =
        new ModelResolution.Ready(
            profile(true, false, "https://example.invalid/v1", true),
            config("https://example.invalid/v1", true),
            API_KEY,
            true);
    assertThat(ready.toString()).doesNotContain(API_KEY).contains("[REDACTED]");

    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/v1/responses",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          byte[] body =
              ("{\"error\":{\"message\":\"rate limited with " + API_KEY + "\"}}")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "application/json");
          exchange.sendResponseHeaders(429, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      AgentCaptureAiEnricher enricher = enricherFor(endpoint, false);
      EnrichmentRequest request =
          EnrichmentRequest.builder()
              .ownerId(OWNER)
              .captureId("cap-rate-limit")
              .kind("note")
              .rawText("速率限制测试")
              .build();
      EnrichmentResult result = enricher.enrich(request);
      assertThat(result.outcome()).isEqualTo(EnrichmentOutcome.FAILED);
      assertThat(result.errorCode()).isEqualTo("model_rate_limited");
      assertThat(result.toString()).doesNotContain(API_KEY);
    } finally {
      server.stop(0);
    }
  }

  @Test
  void captureWebLookupMapsInvalidInputAndTavilyFailuresWithoutLeakingDetails() {
    ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
    when(toolServices.current(OWNER, ToolServiceProvider.TAVILY))
        .thenReturn(
            Optional.of(
                new ToolServiceConnection(
                    OWNER,
                    ToolServiceProvider.TAVILY,
                    "tvly-ver-2",
                    "tvly-secret",
                    null,
                    false,
                    null)));
    TavilyGateway tavilyGateway = mock(TavilyGateway.class);

    CaptureWebLookup webLookup =
        new CaptureWebLookup(providerOf(toolServices), providerOf(tavilyGateway));
    ActiveLookup active = webLookup.resolve(OWNER).orElseThrow();
    Toolkit toolkit = webLookup.buildToolkit(active);

    // 1. 私网地址必须被 TavilyRequest 拒绝并映射为 invalid_input，不触发网关调用。
    Map<String, Object> privateInput = Map.of("urls", List.of("http://127.0.0.1/internal"));
    ToolResultBlock privateResult = invokeToolkitTool(toolkit, "tavily_extract", privateInput);
    assertThat(privateResult.getOutput().toString()).contains("invalid_input");
    verifyNoInteractions(tavilyGateway);

    // 2. TavilyCallException 映射为受控 tavily_<reason> 错误码。
    when(tavilyGateway.execute(eq(OWNER), eq("tvly-ver-2"), any(), any(), any()))
        .thenThrow(new TavilyCallException("rate_limited", false));
    Map<String, Object> searchInput = Map.of("query", "Java 25", "maxResults", 2);
    ToolResultBlock rateLimited = invokeToolkitTool(toolkit, "tavily_search", searchInput);
    assertThat(rateLimited.getOutput().toString()).contains("tavily_rate_limited");

    // 3. 未知运行时异常降级为 tavily_unavailable，不泄露原始异常敏感信息。
    when(tavilyGateway.execute(eq(OWNER), eq("tvly-ver-2"), any(), any(), any()))
        .thenThrow(new IllegalStateException("upstream leaked " + API_KEY));
    ToolResultBlock unavailable = invokeToolkitTool(toolkit, "tavily_search", searchInput);
    assertThat(unavailable.getOutput().toString())
        .contains("tavily_unavailable")
        .doesNotContain(API_KEY);
  }

  private static ToolResultBlock invokeToolkitTool(
      Toolkit toolkit, String toolName, Map<String, Object> input) {
    ToolUseBlock use =
        ToolUseBlock.builder().id("call-" + toolName).name(toolName).input(input).build();
    ToolCallParam param = ToolCallParam.builder().toolUseBlock(use).input(input).build();
    return toolkit.getTool(toolName).callAsync(param).block();
  }
}
