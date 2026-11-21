package com.donts.backend.agent.infrastructure.engine.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.model.dto.ModelCatalogHead;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentOutcome;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentResult;
import com.donts.backend.capture.api.CaptureAiEnricher.ImageSample;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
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

class AgentCaptureAiEnricherTest {
  private static final String OWNER = "owner-1";
  private static final String PROFILE_ID = "profile-1";
  private static final String VERSION_ID = "version-1";
  private static final String API_KEY = "synthetic-enricher-secret-key";

  @Test
  void returnsSkippedWhenNoDefaultModelOrDisabledOrEmptyRequest() {
    ModelProfileStore store = mock(ModelProfileStore.class);
    ModelCredentials credentials = mock(ModelCredentials.class);
    AgentCaptureAiEnricher enricher = new AgentCaptureAiEnricher(store, credentials);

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

    AgentCaptureAiEnricher enricher = new AgentCaptureAiEnricher(store, credentials);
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

  private static AgentCaptureAiEnricher enricherFor(String baseUrl, Boolean supportsVision) {
    ModelProfileStore store = mock(ModelProfileStore.class);
    ModelCredentials credentials = mock(ModelCredentials.class);
    when(store.head(OWNER)).thenReturn(new ModelCatalogHead("personal", PROFILE_ID));
    when(store.find(OWNER, PROFILE_ID))
        .thenReturn(Optional.of(profile(true, false, baseUrl, supportsVision)));
    when(store.configuration(OWNER, VERSION_ID)).thenReturn(Optional.of(config(baseUrl, true)));
    when(credentials.decrypt(OWNER, VERSION_ID, "cipher-text")).thenReturn(API_KEY);
    return new AgentCaptureAiEnricher(store, credentials);
  }

  private static ModelProfileView profile(
      boolean enabled, boolean archived, String baseUrl, Boolean supportsVision) {
    return ModelProfileView.builder()
        .id(PROFILE_ID)
        .revision(1L)
        .configurationVersionId(VERSION_ID)
        .name("默认模型")
        .baseUrl(baseUrl)
        .modelName("synthetic-model")
        .enabled(enabled)
        .archived(archived)
        .hasApiKey(true)
        .reasoningSummary(false)
        .options(ModelExecutionOptions.defaults())
        .supportedEfforts(Set.of())
        .supportsVision(supportsVision)
        .build();
  }

  private static ModelConfiguration config(String baseUrl, boolean enabled) {
    return ModelConfiguration.builder()
        .id(VERSION_ID)
        .ownerId(OWNER)
        .revision(1L)
        .baseUrl(baseUrl)
        .modelName("synthetic-model")
        .enabled(enabled)
        .credential("cipher-text")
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
          new AgentCaptureAiEnricher(store, credentials) {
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
}
