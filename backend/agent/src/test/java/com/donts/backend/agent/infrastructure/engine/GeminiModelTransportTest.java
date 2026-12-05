package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.RecoveryToolPolicy;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.slf4j.LoggerFactory;

class GeminiModelTransportTest {
  @Test
  void proxyCarriesHeadersAndNeverFollowsRedirects() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var uri = new AtomicReference<String>();
    var key = new AtomicReference<String>();
    var auth = new AtomicReference<String>();
    var leaked = new AtomicBoolean();
    server.createContext(
        "/proxy",
        exchange -> {
          uri.set(exchange.getRequestURI().toString());
          key.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
          auth.set(exchange.getRequestHeaders().getFirst("X-Proxy-Authorization"));
          exchange
              .getResponseHeaders()
              .add("Location", "http://127.0.0.1:" + server.getAddress().getPort() + "/leak");
          exchange.sendResponseHeaders(302, -1);
          exchange.close();
        });
    server.createContext(
        "/leak",
        exchange -> {
          leaked.set(true);
          exchange.sendResponseHeaders(200, -1);
          exchange.close();
        });
    server.start();
    try {
      var proxy =
          new OutboundProxyConfig(
              "http://127.0.0.1:" + server.getAddress().getPort(), "worker-secret");
      var model =
          AgentModelFactory.buildModel(
              config(),
              "gemini-secret",
              512,
              null,
              null,
              Duration.ofSeconds(8),
              owner -> Optional.of(proxy));
      assertThatThrownBy(
              () ->
                  model.stream(List.of(user()), List.of(), null).blockLast(Duration.ofSeconds(10)))
          .isInstanceOf(Exception.class);
      assertThat(uri.get())
          .startsWith("/proxy?url=")
          .doesNotContain("gemini-secret", "worker-secret");
      assertThat(key.get()).isEqualTo("gemini-secret");
      assertThat(auth.get()).isEqualTo("Bearer worker-secret");
      assertThat(leaked.get()).isFalse();
      assertThatThrownBy(
              () ->
                  AgentModelFactory.buildModel(
                      config(),
                      "x",
                      512,
                      null,
                      null,
                      Duration.ofSeconds(8),
                      owner -> Optional.empty()))
          .isInstanceOf(RuntimeException.class);
    } finally {
      server.stop(0);
    }
  }

  @Test
  void rejectsUnknownProtocolAndUnsupportedReasoningOptions() {
    var resolver = (com.donts.backend.common.net.OutboundProxyResolver) owner -> Optional.empty();
    var unknown = config().toBuilder().apiStyle("unknown").useProxy(false).build();
    var nonThinkingGemini =
        config().toBuilder().modelName("gemini-2.0-flash").useProxy(false).build();
    var nonThinkingSummary = nonThinkingGemini.toBuilder().reasoningSummary(true).build();
    var imageGemini =
        config().toBuilder().modelName("gemini-2.5-flash-image").useProxy(false).build();
    var gemini25Pro = config().toBuilder().modelName("gemini-2.5-pro").useProxy(false).build();
    var gemini31Pro = config().toBuilder().modelName("gemini-3.1-pro").useProxy(false).build();

    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    unknown, "x", 512, null, null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    nonThinkingSummary, "x", 512, null, null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    nonThinkingGemini, "x", 512, "high", null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    imageGemini, "x", 512, "low", null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    // Gemini 2.5 Pro 拒绝 none / xhigh；Gemini 3.1 Pro 拒绝 max / none。
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    gemini25Pro, "x", 512, "none", null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    gemini25Pro, "x", 512, "xhigh", null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    gemini31Pro, "x", 512, "max", null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);

    // 合法思考模型构建成功（不抛出异常）。
    assertThat(
            AgentModelFactory.buildModel(
                gemini31Pro.toBuilder().reasoningSummary(true).build(),
                "x",
                512,
                "high",
                null,
                Duration.ofSeconds(5),
                resolver))
        .isNotNull();
    assertThat(
            AgentModelFactory.buildModel(
                config().toBuilder().modelName("gemini-2.5-flash").useProxy(false).build(),
                "x",
                512,
                "none",
                null,
                Duration.ofSeconds(5),
                resolver))
        .isNotNull();
  }

  @Test
  void geminiThinkingConfigEnforcesStrictMutualExclusionOnWire() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var bodies = new java.util.concurrent.CopyOnWriteArrayList<String>();
    server.createContext(
        "/proxy",
        exchange -> {
          bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          byte[] sse =
              ("data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"ok\"}]},"
                      + "\"finishReason\":\"STOP\"}]}\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, sse.length);
          try (var out = exchange.getResponseBody()) {
            out.write(sse);
          }
        });
    server.start();
    try {
      var proxy =
          new OutboundProxyConfig(
              "http://127.0.0.1:" + server.getAddress().getPort(), "worker-secret");

      // 1. Gemini 3.1 Pro + high + reasoningSummary=true -> 仅发 thinkingLevel=HIGH 与
      // includeThoughts=true，绝不发 thinkingBudget。
      var gemini31 =
          AgentModelFactory.buildModel(
              config().toBuilder().modelName("gemini-3.1-pro").reasoningSummary(true).build(),
              "test-key",
              512,
              "high",
              null,
              Duration.ofSeconds(8),
              owner -> Optional.of(proxy));
      gemini31.stream(List.of(user()), List.of(), null).collectList().block(Duration.ofSeconds(10));

      // 2. Gemini 2.5 Flash + high + reasoningSummary=true -> 仅发 thinkingBudget=24576 与
      // includeThoughts=true，绝不发 thinkingLevel。
      var gemini25High =
          AgentModelFactory.buildModel(
              config().toBuilder().modelName("gemini-2.5-flash").reasoningSummary(true).build(),
              "test-key",
              512,
              "high",
              null,
              Duration.ofSeconds(8),
              owner -> Optional.of(proxy));
      gemini25High.stream(List.of(user()), List.of(), null)
          .collectList()
          .block(Duration.ofSeconds(10));

      // 3. Gemini 2.5 Flash + none + reasoningSummary=true -> 仅发 thinkingBudget=0，不发
      // includeThoughts，不发 thinkingLevel。
      var gemini25None =
          AgentModelFactory.buildModel(
              config().toBuilder().modelName("gemini-2.5-flash").reasoningSummary(true).build(),
              "test-key",
              512,
              "none",
              null,
              Duration.ofSeconds(8),
              owner -> Optional.of(proxy));
      gemini25None.stream(List.of(user()), List.of(), null)
          .collectList()
          .block(Duration.ofSeconds(10));

      // 4. 上游显式传入 thinkingBudget 时严格保底不覆写，也不追加 thinkingLevel。
      GenerateOptions explicitBudget = GenerateOptions.builder().thinkingBudget(4096).build();
      gemini31.stream(List.of(user()), List.of(), explicitBudget)
          .collectList()
          .block(Duration.ofSeconds(10));

      assertThat(bodies).hasSize(4);
      assertThat(bodies.get(0))
          .contains("\"thinkingLevel\":\"HIGH\"")
          .contains("\"includeThoughts\":true")
          .doesNotContain("thinkingBudget");
      assertThat(bodies.get(1))
          .contains("\"thinkingBudget\":24576")
          .contains("\"includeThoughts\":true")
          .doesNotContain("thinkingLevel");
      assertThat(bodies.get(2))
          .contains("\"thinkingBudget\":0")
          .doesNotContain("includeThoughts")
          .doesNotContain("thinkingLevel");
      assertThat(bodies.get(3))
          .contains("\"thinkingBudget\":4096")
          .contains("\"includeThoughts\":true")
          .doesNotContain("thinkingLevel");
    } finally {
      server.stop(0);
    }
  }

  @Test
  void thoughtSignatureSurvivesToolResultReplay() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var requests = new java.util.concurrent.CopyOnWriteArrayList<String>();
    server.createContext(
        "/proxy",
        exchange -> {
          requests.add(
              new String(
                  exchange.getRequestBody().readAllBytes(),
                  java.nio.charset.StandardCharsets.UTF_8));
          String part =
              requests.size() == 1
                  ? "{\"functionCall\":{\"name\":\"lookup_weather\",\"args\":{\"city\":\"Shanghai\"}},\"thoughtSignature\":\"c2lnbmF0dXJl\"}"
                  : "{\"text\":\"sunny\"}";
          byte[] bytes =
              ("data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":["
                      + part
                      + "]},\"finishReason\":\"STOP\"}]}\n\n")
                  .getBytes(java.nio.charset.StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
    try {
      var proxy =
          new OutboundProxyConfig(
              "http://127.0.0.1:" + server.getAddress().getPort(), "worker-secret");
      var model =
          AgentModelFactory.buildModel(
              config(),
              "test-key",
              512,
              null,
              null,
              Duration.ofSeconds(8),
              owner -> Optional.of(proxy));
      var tool =
          ToolSchema.builder()
              .name("lookup_weather")
              .description("weather")
              .parameters(Map.of("type", "object"))
              .build();
      var visionUser =
          Msg.builder()
              .role(MsgRole.USER)
              .content(
                  TextBlock.builder().text("Describe this image").build(),
                  new ImageBlock(new Base64Source("image/png", "aW1hZ2U=")))
              .build();
      var first =
          model.stream(List.of(visionUser), List.of(tool), null)
              .collectList()
              .block(Duration.ofSeconds(10));
      assertThat(first).isNotNull();
      var call =
          first.stream()
              .flatMap(r -> r.getContent().stream())
              .filter(ToolUseBlock.class::isInstance)
              .map(ToolUseBlock.class::cast)
              .findFirst()
              .orElseThrow();
      var response =
          ToolResultBlock.builder()
              .id(call.getId())
              .name(call.getName())
              .output(
                  List.of(
                      TextBlock.builder().text("sunny").build(),
                      new ImageBlock(new Base64Source("image/png", "cmVzdWx0LWltYWdl"))))
              .build();
      var history =
          List.of(
              user(),
              Msg.builder().role(MsgRole.ASSISTANT).content(call).build(),
              Msg.builder().role(MsgRole.TOOL).content(response).build());
      model.stream(history, List.of(tool), null).collectList().block(Duration.ofSeconds(10));
      assertThat(requests).hasSize(2);
      assertThat(requests.getFirst()).contains("inlineData", "image/png", "aW1hZ2U=");
      assertThat(requests.get(1))
          .contains("c2lnbmF0dXJl", "functionResponse", "inlineData", "cmVzdWx0LWltYWdl")
          .doesNotContain("can be found at:");
    } finally {
      server.stop(0);
    }
  }

  @ParameterizedTest
  @EnumSource(
      value = IncompleteModelOutputException.Reason.class,
      names = {
        "MAX_TOKENS",
        "MALFORMED_FUNCTION_CALL",
        "UNEXPECTED_TOOL_CALL",
        "PROVIDER_INCOMPLETE"
      })
  void reportsKnownIncompleteToolStreamWithoutLeakingContent(
      IncompleteModelOutputException.Reason reason) throws Exception {
    String content = "private-argument\n" + "合成正文，用于验证大参数。\n".repeat(2_100);
    var call =
        Map.of("name", "write_file", "args", Map.of("path", "probe.txt", "content", content));
    var candidate =
        Map.of("content", Map.of("role", "model", "parts", List.of(Map.of("functionCall", call))));
    String chunk = JsonUtils.toJson(Map.of("candidates", List.of(candidate)));
    assertThat(chunk.getBytes(StandardCharsets.UTF_8).length).isGreaterThan(65_536);
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/proxy",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, 0);
          try (var output = exchange.getResponseBody()) {
            output.write(("data: " + chunk + "\n\n").getBytes(StandardCharsets.UTF_8));
            output.flush();
            output.write(
                ("data: {\"candidates\":[{\"finishReason\":\"" + reason.name() + "\"}]}\n\n")
                    .getBytes(StandardCharsets.UTF_8));
          }
        });
    var logger = (Logger) LoggerFactory.getLogger(SelectedTaskModel.class);
    var logs = new ListAppender<ILoggingEvent>();
    logs.start();
    logger.addAppender(logs);
    server.start();
    try {
      var model = selectedGeminiModel(server);
      var streamed = new ArrayList<ChatResponse>();
      assertThatThrownBy(
              () ->
                  model.stream(List.of(user()), List.of(), null)
                      .doOnNext(streamed::add)
                      .blockLast(Duration.ofSeconds(10)))
          .isInstanceOfSatisfying(
              IncompleteModelOutputException.class,
              failure -> assertThat(failure.getReason()).isEqualTo(reason));
      assertThat(
              streamed.stream()
                  .flatMap(response -> response.getContent().stream())
                  .filter(ToolUseBlock.class::isInstance)
                  .map(ToolUseBlock.class::cast))
          .singleElement()
          .satisfies(tool -> assertThat(tool.getInput()).containsEntry("content", content));
      assertThat(logs.list)
          .singleElement()
          .satisfies(
              event -> {
                assertThat(event.getFormattedMessage())
                    .contains("task-id", "run-id", "request-id", "gemini", reason.name())
                    .doesNotContain(
                        "private-argument", "private-proxy-token", "private-provider-token");
                assertThat(event.getThrowableProxy()).isNull();
              });
    } finally {
      logger.detachAppender(logs);
      logs.stop();
      server.stop(0);
    }
  }

  @ParameterizedTest
  @CsvSource({
    "gemini,524",
    "gemini,504",
    "gemini,408",
    "responses,524",
    "responses,504",
    "responses,408"
  })
  void gatewayTimeoutIsRecognizedAcrossBothProviderSdks(String transport, int status)
      throws Exception {
    var server = AgentModelFactoryTest.server();
    server.createContext(
        "/",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          exchange.sendResponseHeaders(status, -1);
          exchange.close();
        });
    server.start();
    try {
      var model =
          "gemini".equals(transport)
              ? selectedGeminiModel(server)
              : SelectedTaskModelBoundaryTest.selected(
                  ModelTestFactory.create(
                      ModelTestFactory.factory(AgentModelFactoryTest.base(server))));
      assertThatThrownBy(
              () ->
                  model.stream(List.of(user()), List.of(), null).blockLast(Duration.ofSeconds(10)))
          .isInstanceOfSatisfying(
              IncompleteModelOutputException.class,
              failure -> assertThat(failure.getReason().name()).isEqualTo("REQUEST_TIMEOUT"));
    } finally {
      server.stop(0);
    }
  }

  @Test
  void logsNumericProviderFailureWithoutResponseBody() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/proxy",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          exchange.getResponseHeaders().add("Content-Type", "application/json");
          var response =
              "{\"error\":{\"code\":429,\"message\":\"private-provider-response\"}}"
                  .getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(429, response.length);
          try (var output = exchange.getResponseBody()) {
            output.write(response);
          }
        });
    var logger = (Logger) LoggerFactory.getLogger(SelectedTaskModel.class);
    var sdkLogger = (Logger) LoggerFactory.getLogger("io.agentscope");
    Level previousSdkLevel = sdkLogger.getLevel();
    // 纯 agent 测试没有加载产品 application.yaml 中相同的 SDK 日志隔离。
    sdkLogger.setLevel(Level.OFF);
    var logs = new ListAppender<ILoggingEvent>();
    logs.start();
    logger.addAppender(logs);
    server.start();
    try {
      var model = selectedGeminiModel(server);
      assertThatThrownBy(
              () ->
                  model.stream(List.of(user()), List.of(), null).blockLast(Duration.ofSeconds(10)))
          .isInstanceOf(RuntimeException.class);
      assertThat(logs.list)
          .hasSize(5)
          .allSatisfy(
              event -> {
                assertThat(event.getFormattedMessage())
                    .doesNotContain(
                        "private-provider-response",
                        "private-proxy-token",
                        "private-provider-token");
                assertThat(event.getThrowableProxy()).isNull();
              });
      assertThat(logs.list)
          .filteredOn(event -> event.getFormattedMessage().contains("Agent 模型流异常"))
          .hasSize(3)
          .allSatisfy(
              event ->
                  assertThat(event.getFormattedMessage())
                      .contains(
                          "task-id", "run-id", "request-id", "transport=gemini", "httpStatus=429"));
    } finally {
      logger.detachAppender(logs);
      logs.stop();
      sdkLogger.setLevel(previousSdkLevel);
      server.stop(0);
    }
  }

  @ParameterizedTest
  @CsvSource({"/home/user/workspace/report.html,true", "other.html,false", "missing-schema,false"})
  void fileRecoveryDeclaresOnlyEditAndChecksTheReturnedPath(String returnedPath, boolean accepted)
      throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var requests = new java.util.concurrent.CopyOnWriteArrayList<String>();
    server.createContext(
        "/proxy",
        exchange -> {
          requests.add(
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          var edit =
              Map.of(
                  "name",
                  "edit_file",
                  "args",
                  Map.of("path", returnedPath, "old_string", "old", "new_string", "new"));
          var part = requests.size() == 1 ? Map.of("functionCall", edit) : Map.of("text", "done");
          var candidate =
              Map.of(
                  "content",
                  Map.of("role", "model", "parts", List.of(part)),
                  "finishReason",
                  "STOP");
          byte[] body =
              ("data: " + JsonUtils.toJson(Map.of("candidates", List.of(candidate))) + "\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          try (var response = exchange.getResponseBody()) {
            response.write(body);
          }
        });
    server.start();
    try {
      var model = selectedGeminiModel(server);
      var schemas =
          List.of("write_file", "edit_file").stream()
              .map(
                  name ->
                      ToolSchema.builder()
                          .name(name)
                          .description(name)
                          .parameters(Map.of("type", "object"))
                          .build())
              .toList();
      model.recoverNextRequest(
          new RecoveryToolPolicy("edit_file", "report.html", null), "只编辑已读文件。", java.util.Set.of());
      boolean missingSchema = "missing-schema".equals(returnedPath);
      List<ToolSchema> exposed = missingSchema ? List.of(schemas.getFirst()) : schemas;
      var recovery = model.stream(List.of(user()), exposed, null);
      if (accepted) {
        assertThat(recovery.collectList().block(Duration.ofSeconds(10)))
            .anySatisfy(
                frame -> assertThat(frame.getContent()).anyMatch(ToolUseBlock.class::isInstance));
      } else {
        assertThatThrownBy(() -> recovery.blockLast(Duration.ofSeconds(10)))
            .isInstanceOfSatisfying(
                IncompleteModelOutputException.class,
                error ->
                    assertThat(error.getReason())
                        .isEqualTo(IncompleteModelOutputException.Reason.UNEXPECTED_TOOL_CALL));
      }
      model.stream(List.of(user()), schemas, null).blockLast(Duration.ofSeconds(10));
      assertThat(requests).hasSize(missingSchema ? 1 : 2);
      if (!missingSchema) {
        assertThat(requests.getFirst())
            .contains("\"name\":\"edit_file\"")
            .doesNotContain("\"name\":\"write_file\"");
      }
      assertThat(requests.getLast()).contains("\"name\":\"edit_file\"", "\"name\":\"write_file\"");
    } finally {
      server.stop(0);
    }
  }

  private static SelectedTaskModel selectedGeminiModel(HttpServer server) {
    var proxy =
        new OutboundProxyConfig(
            "http://127.0.0.1:" + server.getAddress().getPort(), "private-proxy-token");
    var raw =
        AgentModelFactory.buildModel(
            config(),
            "private-provider-token",
            512,
            null,
            null,
            Duration.ofSeconds(8),
            owner -> Optional.of(proxy));
    var lease = RunLease.builder().taskId("task-id").runId("run-id").build();
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var binding =
        ModelRequestBinding.builder()
            .requestId("request-id")
            .model(new ModelView("profile", "test", "version", true, "gemini"))
            .dispatchAllowed(true)
            .options(new ModelExecutionOptions(null, 512, 30))
            .remaining(new ExecutionBudgetRemaining(60_000, 512))
            .build();
    when(selections.beginRequest(eq(lease), anyString(), anyBoolean())).thenReturn(binding);
    when(factory.createBound(eq(binding), any())).thenReturn(raw);
    var model = new SelectedTaskModel(selections, factory, lease);
    model.setModelGate(new AgentModelGate());
    model.setTransientRetryBackoffs(List.of(Duration.ZERO, Duration.ZERO));
    return model;
  }

  @Test
  @EnabledIfEnvironmentVariable(named = "RUN_GEMINI_REAL_TEST", matches = "true")
  void realForcedToolCallThroughProxy() throws Exception {
    var proxy =
        new OutboundProxyConfig(
            System.getenv("OUTBOUND_PROXY_URL"), System.getenv("PROXY_AUTH_TOKEN"));
    var model =
        AgentModelFactory.buildModel(
            config(),
            System.getenv("GEMINI_API_KEY"),
            2048,
            null,
            null,
            Duration.ofSeconds(90),
            owner -> Optional.of(proxy));
    var tool =
        ToolSchema.builder()
            .name("read_chart")
            .description("Read the test chart")
            .parameters(Map.of("type", "object", "properties", Map.of()))
            .build();
    var options =
        GenerateOptions.builder().toolChoice(new ToolChoice.Specific("read_chart")).build();
    Msg question =
        Msg.builder()
            .role(MsgRole.USER)
            .textContent(
                "Call read_chart to obtain an image. Then answer only the English name of the color you see. The chart is a single solid color.")
            .build();
    var results =
        model.stream(List.of(question), List.of(tool), options)
            .collectList()
            .block(Duration.ofSeconds(100));
    assertThat(results).isNotNull();
    var calls =
        results.stream()
            .flatMap(r -> r.getContent().stream())
            .filter(ToolUseBlock.class::isInstance)
            .map(ToolUseBlock.class::cast)
            .toList();
    assertThat(calls).isNotEmpty();
    var call = calls.getLast();
    var bitmap =
        new java.awt.image.BufferedImage(40, 40, java.awt.image.BufferedImage.TYPE_INT_RGB);
    var paint = bitmap.createGraphics();
    try {
      paint.setColor(java.awt.Color.RED);
      paint.fillRect(0, 0, 40, 40);
    } finally {
      paint.dispose();
    }
    var bytes = new java.io.ByteArrayOutputStream();
    assertThat(javax.imageio.ImageIO.write(bitmap, "png", bytes)).isTrue();
    var image =
        new ImageBlock(
            new Base64Source("image/png", Base64.getEncoder().encodeToString(bytes.toByteArray())));
    var response =
        ToolResultBlock.builder().id(call.getId()).name(call.getName()).output(image).build();
    var history =
        List.of(
            question,
            Msg.builder().role(MsgRole.ASSISTANT).content(call).build(),
            Msg.builder().role(MsgRole.TOOL).content(response).build());
    var second =
        model.stream(history, List.of(tool), null).collectList().block(Duration.ofSeconds(100));
    assertThat(second).isNotNull();
    String answer =
        second.stream()
            .flatMap(r -> r.getContent().stream())
            .filter(TextBlock.class::isInstance)
            .map(TextBlock.class::cast)
            .map(TextBlock::getText)
            .collect(java.util.stream.Collectors.joining());
    assertThat(answer.strip()).matches("(?i)red[.!]?");
  }

  private static ModelConfiguration config() {
    return ModelConfiguration.builder()
        .ownerId("owner")
        .baseUrl("https://generativelanguage.googleapis.com")
        .modelName("gemini-flash-latest")
        .apiStyle("gemini")
        .useProxy(true)
        .enabled(true)
        .build();
  }

  private static Msg user() {
    return Msg.builder().role(MsgRole.USER).textContent("Find the weather in Shanghai.").build();
  }
}
