package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.engine.model.MeteredModel;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.agent.accumulator.ToolCallsAccumulator;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.model.transport.OkHttpTransport;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.StandardEnvironment;
import reactor.core.scheduler.Schedulers;

class AgentModelFactoryTest {
  static AgentModelProperties properties(String style, String url) {
    var p = new AgentModelProperties();
    p.setEnabled(true);
    p.setApiStyle(style);
    p.setAllowLoopbackHttp(true);
    p.setBaseUrl(url);
    p.setApiKey("synthetic-secret");
    p.setModelName("synthetic-model");
    return p;
  }

  static HttpServer server() throws Exception {
    return HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
  }

  static String base(HttpServer s) {
    return "http://127.0.0.1:" + s.getAddress().getPort() + "/v1";
  }

  static List<Msg> messages() {
    return List.of(
        Msg.builder().role(MsgRole.USER).textContent("earlier question").build(),
        Msg.builder().role(MsgRole.ASSISTANT).textContent("earlier answer").build(),
        Msg.builder().role(MsgRole.USER).textContent("current question").build());
  }

  static String event(String type, Map<String, Object> data) {
    var e = new LinkedHashMap<>(data);
    e.put("type", type);
    e.put("sequence_number", 1);
    return "event: " + type + "\ndata: " + JsonUtils.toJson(e) + "\n\n";
  }

  static String terminal(String status, List<?> output) {
    return event(
        "response." + status,
        Map.of(
            "response",
            Map.of(
                "id",
                "resp_1",
                "object",
                "response",
                "created_at",
                1,
                "status",
                status,
                "model",
                "synthetic-model",
                "output",
                output)));
  }

  @Test
  void defaultsToResponsesAndRejectsChatCompletionsConfiguration() {
    var runner =
        new ApplicationContextRunner()
            .withInitializer(
                ctx ->
                    ctx.getEnvironment()
                        .getPropertySources()
                        .remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME))
            .withUserConfiguration(BindingConfiguration.class);
    runner.run(
        ctx ->
            assertThat(ctx.getBean(AgentModelProperties.class).getApiStyle())
                .isEqualTo("responses"));
    runner
        .withPropertyValues("backend.agent.api-style=responses")
        .run(
            ctx ->
                assertThat(ctx.getBean(AgentModelProperties.class).binding().apiStyle())
                    .isEqualTo("responses"));
    for (String style : List.of("chat", "unknown"))
      runner
          .withPropertyValues("backend.agent.api-style=" + style)
          .run(
              ctx ->
                  assertThat(ctx.getStartupFailure())
                      .hasStackTraceContaining("Only Responses API is supported"));
  }

  @Test
  void acceptsTerminalUsageWithoutProviderSpecificCacheWriteCounter() throws Exception {
    for (boolean completeUsage : List.of(false, true)) {
      for (boolean multiline : List.of(false, true)) {
        HttpServer server = server();
        server.createContext(
            "/",
            e -> {
              var details = new LinkedHashMap<String, Object>();
              details.put("cached_tokens", 0);
              if (completeUsage) details.put("cache_write_tokens", 7);
              var usage =
                  Map.of(
                      "input_tokens",
                      11,
                      "output_tokens",
                      13,
                      "total_tokens",
                      24,
                      "input_tokens_details",
                      details,
                      "output_tokens_details",
                      Map.of("reasoning_tokens", 9));
              var response =
                  Map.of(
                      "id",
                      "resp_1",
                      "created_at",
                      1,
                      "model",
                      "synthetic-model",
                      "output",
                      List.of(),
                      "status",
                      "completed",
                      "usage",
                      usage);
              String body =
                  event(
                          "response.output_text.delta",
                          Map.of(
                              "delta",
                              "回答",
                              "item_id",
                              "msg_1",
                              "output_index",
                              0,
                              "content_index",
                              0))
                      + event("response.completed", Map.of("response", response));
              if (multiline) {
                body =
                    body.replace("data: {", ": preserved comment\nid: stream\ndata: {\ndata: ")
                        .replace("}\n\n", "\ndata: }\n\n");
              }
              byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
              e.getResponseHeaders().add("Content-Type", "text/event-stream");
              e.sendResponseHeaders(200, bytes.length);
              e.getResponseBody().write(bytes);
              e.close();
            });
        server.start();
        var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
        try (var factory =
            new AgentModelFactory(
                properties("responses", base(server)),
                transport,
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.model.ModelSettings.class))) {
          Model metered =
              new MeteredModel(factory.create(), () -> {}, () -> true, Schedulers.immediate());
          var responses =
              metered.stream(messages(), List.of(), null)
                  .collectList()
                  .block(Duration.ofSeconds(5));
          assertThat(responses.getLast().getFinishReason()).isEqualTo("stop");
          assertThat(
                  responses.stream()
                      .flatMap(r -> r.getContent().stream())
                      .filter(TextBlock.class::isInstance)
                      .map(b -> ((TextBlock) b).getText())
                      .toList())
              .contains("回答");
          if (completeUsage) {
            assertThat(responses.getLast().getUsage().getOutputTokens()).isEqualTo(13);
            assertThat(responses.getLast().getUsage().getCacheCreationTokens()).isEqualTo(7);
          } else {
            assertThat(responses.getLast().getUsage()).isNull();
          }
        } finally {
          transport.close();
          server.stop(0);
        }
      }
    }
  }

  @Test
  void configuredReasoningEffortIsVersionedAndUsesResponsesNativeField() throws Exception {
    for (String style : List.of("responses")) {
      var request = new AtomicReference<Map<?, ?>>();
      HttpServer server = server();
      server.createContext(
          "/",
          e -> {
            request.set(
                JsonUtils.fromJson(
                    new String(e.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                    Map.class));
            String body = terminal("completed", List.of());
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            e.getResponseHeaders().add("Content-Type", "text/event-stream");
            e.sendResponseHeaders(200, bytes.length);
            e.getResponseBody().write(bytes);
            e.close();
          });
      server.start();
      var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
      var p = properties(style, base(server));
      String defaultVersion = p.binding().version();
      assertThat(p.getCompletionReasoningEffort()).isNull();
      p.setCompletionReasoningEffort("none");
      assertThat(p.binding().version()).isNotEqualTo(defaultVersion);
      try (var factory =
          new AgentModelFactory(
              p,
              transport,
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.model.ModelSettings.class))) {
        assertThat(
                factory.create().stream(
                        messages(),
                        List.of(),
                        GenerateOptions.builder()
                            .maxTokens(2048)
                            .reasoningEffort(p.getCompletionReasoningEffort())
                            .build())
                    .collectList()
                    .block(Duration.ofSeconds(5)))
            .isNotEmpty();
        assertThat(request.get().get("reasoning")).isEqualTo(Map.of("effort", "none"));
        p.setCompletionReasoningEffort("");
        assertThat(p.getCompletionReasoningEffort()).isNull();
        assertThat(p.binding().version()).isEqualTo(defaultVersion);
        assertThatThrownBy(() -> p.setCompletionReasoningEffort("unbounded"))
            .isInstanceOf(IllegalArgumentException.class);
      } finally {
        transport.close();
        server.stop(0);
      }
    }
  }

  @Test
  void checksAddressesAndNeverSerializesSecrets() {
    for (String style : List.of("responses")) {
      var p = properties(style, "https://models.example/v1");
      p.setAllowLoopbackHttp(false);
      assertThat(p.binding().available()).isTrue();
      for (String url :
          List.of(
              "http://models.example/v1",
              "http://localhost/v1",
              "http://127.0.0.1/v1",
              "https://user:password@models.example/v1",
              "https://models.example/v1?q=1",
              "https://models.example/v1#fragment")) {
        p.setBaseUrl(url);
        assertThat(p.binding().available()).as(url).isFalse();
      }
      p.setAllowLoopbackHttp(true);
      for (String url : List.of("http://127.0.0.1/v1", "http://[::1]/v1")) {
        p.setBaseUrl(url);
        assertThat(p.binding().available()).isTrue();
      }
      p.setBaseUrl("http://localhost/v1");
      assertThat(p.binding().available()).isFalse();
      assertThat(JsonUtils.toJson(p.binding()))
          .doesNotContain("synthetic-secret", "apiKey", "baseUrl")
          .contains("apiStyle");
    }
  }

  @Test
  void refusesCrossOriginRedirectsWithoutForwardingAuthorization() throws Exception {
    for (String style : List.of("responses")) {
      for (int code : List.of(301, 302, 303, 307, 308)) {
        AtomicInteger targetCalls = new AtomicInteger();
        HttpServer target = server();
        target.createContext(
            "/target",
            e -> {
              targetCalls.incrementAndGet();
              e.sendResponseHeaders(200, -1);
              e.close();
            });
        target.start();
        HttpServer source = server();
        AtomicInteger sourceCalls = new AtomicInteger();
        source.createContext(
            "/",
            e -> {
              sourceCalls.incrementAndGet();
              assertThat(e.getRequestHeaders().getFirst("Authorization"))
                  .isEqualTo("Bearer synthetic-secret");
              e.getResponseHeaders()
                  .add("Location", "http://127.0.0.1:" + target.getAddress().getPort() + "/target");
              e.sendResponseHeaders(code, -1);
              e.close();
            });
        source.start();
        var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
        try (var factory =
            new AgentModelFactory(
                properties(style, base(source)),
                transport,
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.model.ModelSettings.class))) {
          assertThatThrownBy(
                  () ->
                      factory.create().stream(messages(), List.of(), null)
                          .collectList()
                          .block(Duration.ofSeconds(5)))
              .isInstanceOf(RuntimeException.class);
          assertThat(sourceCalls).hasValue(1);
          assertThat(targetCalls).hasValue(0);
        } finally {
          transport.close();
          source.stop(0);
          target.stop(0);
        }
      }
    }
  }

  @Test
  void streamsTextAndReplaysFullContextWithStatelessRequests() throws Exception {
    AtomicReference<Map<?, ?>> request = new AtomicReference<>();
    HttpServer server = server();
    server.createContext(
        "/v1/responses",
        e -> {
          request.set(
              JsonUtils.fromJson(
                  new String(e.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  Map.class));
          byte[] bytes =
              (event(
                          "response.output_text.delta",
                          Map.of(
                              "delta",
                              "你好",
                              "item_id",
                              "msg_1",
                              "output_index",
                              0,
                              "content_index",
                              0))
                      + terminal("completed", List.of()))
                  .getBytes(StandardCharsets.UTF_8);
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, bytes.length);
          e.getResponseBody().write(bytes);
          e.close();
        });
    server.start();
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory =
        new AgentModelFactory(
            properties("responses", base(server)),
            transport,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.model.ModelSettings.class))) {
      Model model = factory.create();
      var responses =
          model.stream(messages(), List.of(), null).collectList().block(Duration.ofSeconds(5));
      assertThat(
              responses.stream()
                  .flatMap(r -> r.getContent().stream())
                  .filter(TextBlock.class::isInstance)
                  .map(TextBlock.class::cast)
                  .map(TextBlock::getText))
          .containsExactly("你好");
      assertThat(responses.getLast().getFinishReason()).isEqualTo("stop");
      assertThat(request.get().get("store")).isEqualTo(false);
      assertThat(request.get().get("stream")).isEqualTo(true);
      assertThat(request.get().containsKey("previous_response_id")).isFalse();
      assertThat(((Number) request.get().get("max_output_tokens")).intValue()).isEqualTo(16384);
      assertThat(request.get().get("input").toString())
          .contains("earlier question", "earlier answer", "current question");
      assertThat(request.get().get("tools")).isNull();
    } finally {
      transport.close();
      server.stop(0);
    }
  }

  @Test
  void streamsSplitToolCallsForNativeAccumulationAndCountsOneModelReservation() throws Exception {
    AtomicReference<Map<?, ?>> request = new AtomicReference<>();
    HttpServer server = server();
    server.createContext(
        "/v1/responses",
        e -> {
          request.set(
              JsonUtils.fromJson(
                  new String(e.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  Map.class));
          String args = "{\"kind\":\"edit\",\"reason\":\"修改文章\"}";
          Map<String, Object> call =
              Map.of(
                  "id",
                  "fc_1",
                  "type",
                  "function_call",
                  "call_id",
                  "call_1",
                  "name",
                  "choose_task_kind",
                  "arguments",
                  "");
          String body =
              event("response.output_item.added", Map.of("output_index", 0, "item", call))
                  + event(
                      "response.function_call_arguments.delta",
                      Map.of("output_index", 0, "item_id", "fc_1", "delta", args.substring(0, 12)))
                  + event(
                      "response.function_call_arguments.delta",
                      Map.of("output_index", 0, "item_id", "fc_1", "delta", args.substring(12)))
                  + terminal("completed", List.of());
          byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, bytes.length);
          e.getResponseBody().write(bytes);
          e.close();
        });
    server.start();
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory =
        new AgentModelFactory(
            properties("responses", base(server)),
            transport,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.model.ModelSettings.class))) {
      AtomicInteger reservations = new AtomicInteger();
      Model metered =
          new MeteredModel(
              factory.create(), reservations::incrementAndGet, () -> true, Schedulers.immediate());
      ToolSchema choose =
          ToolSchema.builder()
              .name("choose_task_kind")
              .description("choose")
              .parameters(Map.of("type", "object"))
              .build();
      GenerateOptions options =
          GenerateOptions.builder().toolChoice(new ToolChoice.Specific("choose_task_kind")).build();
      var responses =
          metered.stream(messages(), List.of(choose), options)
              .collectList()
              .block(Duration.ofSeconds(5));
      var calls =
          responses.stream()
              .flatMap(r -> r.getContent().stream())
              .filter(ToolUseBlock.class::isInstance)
              .map(ToolUseBlock.class::cast)
              .toList();
      assertThat(calls).hasSize(2);
      ToolCallsAccumulator accumulated = new ToolCallsAccumulator();
      calls.forEach(accumulated::add);
      assertThat(
              JsonUtils.fromJson(
                  accumulated.buildAllToolCalls().getFirst().getContent(), Map.class))
          .isEqualTo(accumulated.buildAllToolCalls().getFirst().getInput());
      assertThat(accumulated.buildAllToolCalls().getFirst().getInput())
          .containsEntry("kind", "edit")
          .containsEntry("reason", "修改文章");
      assertThat(responses.getLast().getFinishReason()).isEqualTo("tool_calls");
      assertThat(reservations).hasValue(1);
      assertThat(request.get().get("tools").toString())
          .contains("function", "choose_task_kind")
          .doesNotContain("web_search", "code_interpreter", "image_generation", "tool_search");
      assertThat(request.get().get("tool_choice").toString()).contains("choose_task_kind");
    } finally {
      transport.close();
      server.stop(0);
    }
  }

  @Test
  void rejectsIncompleteMissingTerminalAndProviderErrorsWithoutLeakingDetailsOrRetrying()
      throws Exception {
    for (String kind : List.of("incomplete", "missing", "error", "failed", "http")) {
      AtomicInteger requests = new AtomicInteger();
      HttpServer server = server();
      server.createContext(
          "/",
          e -> {
            requests.incrementAndGet();
            String body =
                switch (kind) {
                  case "error" ->
                      event(
                          "error",
                          Map.of(
                              "code",
                              "server_error",
                              "message",
                              "synthetic-secret",
                              "param",
                              "ignored"));
                  case "failed" ->
                      event(
                          "response.failed",
                          Map.of(
                              "response",
                              Map.of(
                                  "id",
                                  "resp_1",
                                  "created_at",
                                  1,
                                  "model",
                                  "synthetic-model",
                                  "output",
                                  List.of(),
                                  "status",
                                  "failed",
                                  "error",
                                  Map.of("code", "server_error", "message", "synthetic-secret"))));
                  case "http" -> "{\"error\":{\"message\":\"synthetic-secret\"}}";
                  case "missing" ->
                      event(
                          "response.output_text.delta",
                          Map.of(
                              "delta",
                              "partial",
                              "item_id",
                              "msg_1",
                              "output_index",
                              0,
                              "content_index",
                              0));
                  default -> terminal(kind, List.of());
                };
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            e.getResponseHeaders()
                .add(
                    "Content-Type", kind.equals("http") ? "application/json" : "text/event-stream");
            e.sendResponseHeaders(kind.equals("http") ? 503 : 200, bytes.length);
            e.getResponseBody().write(bytes);
            e.close();
          });
      server.start();
      var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
      PrintStream old = System.err;
      ByteArrayOutputStream logs = new ByteArrayOutputStream();
      try (var factory =
              new AgentModelFactory(
                  properties("responses", base(server)),
                  transport,
                  org.mockito.Mockito.mock(
                      com.donts.backend.agent.application.model.ModelSettings.class));
          var captured = new PrintStream(logs, true, StandardCharsets.UTF_8)) {
        System.setErr(captured);
        Model metered =
            new MeteredModel(factory.create(), () -> {}, () -> true, Schedulers.immediate());
        assertThatThrownBy(
                () ->
                    metered.stream(messages(), List.of(), null)
                        .collectList()
                        .block(Duration.ofSeconds(5)))
            .isInstanceOf(RuntimeException.class)
            .hasStackTraceContaining("Exception")
            .hasMessageNotContaining("synthetic-secret")
            .hasNoCause();
        assertThat(requests).hasValue(1);
        assertThat(logs.toString(StandardCharsets.UTF_8))
            .doesNotContain("synthetic-secret", "current question", "Authorization:");
      } finally {
        System.setErr(old);
        transport.close();
        server.stop(0);
      }
    }
  }

  @Test
  void timesOutAStalledStreamAndCancelsTheSubscription() throws Exception {
    CountDownLatch disconnected = new CountDownLatch(1);
    HttpServer server = server();
    server.createContext(
        "/",
        e -> {
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, 0);
          try {
            for (int i = 0; i < 200; i++) {
              e.getResponseBody().write(": waiting\n\n".getBytes(StandardCharsets.UTF_8));
              e.getResponseBody().flush();
              Thread.sleep(20);
            }
          } catch (IOException closed) {
            disconnected.countDown();
          } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
          } finally {
            e.close();
          }
        });
    server.start();
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory =
        new AgentModelFactory(
            properties("responses", base(server)),
            transport,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.model.ModelSettings.class))) {
      ExecutionConfig config =
          ExecutionConfig.builder().maxAttempts(1).timeout(Duration.ofMillis(150)).build();
      GenerateOptions options = GenerateOptions.builder().executionConfig(config).build();
      AtomicBoolean cancelled = new AtomicBoolean();
      assertThatThrownBy(
              () ->
                  factory.create().stream(messages(), List.of(), options)
                      .doFinally(signal -> cancelled.set(true))
                      .collectList()
                      .block(Duration.ofSeconds(3)))
          .isInstanceOf(RuntimeException.class)
          .hasMessageNotContaining("synthetic-secret")
          .hasNoCause();
      assertThat(cancelled).isTrue();
      assertThat(disconnected.await(3, TimeUnit.SECONDS))
          .as("timeout closes provider socket")
          .isTrue();
    } finally {
      transport.close();
      server.stop(0);
    }
  }

  @Test
  void forbidsServerStateAndHostedToolsBeforeNetworkDispatch() {
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory =
        new AgentModelFactory(
            properties("responses", "https://models.example/v1"),
            transport,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.model.ModelSettings.class))) {
      for (Map<String, Object> params :
          List.of(
              Map.<String, Object>of("store", true),
              Map.<String, Object>of("previous_response_id", "old"),
              Map.<String, Object>of("tools", List.of(Map.of("type", "web_search"))))) {
        GenerateOptions options = GenerateOptions.builder().additionalBodyParams(params).build();
        assertThatThrownBy(
                () ->
                    factory.create().stream(messages(), List.of(), options)
                        .collectList()
                        .block(Duration.ofSeconds(2)))
            .isInstanceOf(IllegalStateException.class);
      }
    } finally {
      transport.close();
    }
  }

  @Test
  void doesNotLogSecretsEchoedInHttpErrorBodiesForEitherStyle() throws Exception {
    for (String style : List.of("responses")) {
      HttpServer server = server();
      server.createContext(
          "/",
          e -> {
            byte[] body =
                "{\"error\":{\"message\":\"synthetic-secret\"}}".getBytes(StandardCharsets.UTF_8);
            e.sendResponseHeaders(503, body.length);
            e.getResponseBody().write(body);
            e.close();
          });
      server.start();
      var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
      var logger =
          (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger(OkHttpTransport.class);
      var appender =
          new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
      appender.start();
      logger.addAppender(appender);
      try (var factory =
          new AgentModelFactory(
              properties(style, base(server)),
              transport,
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.model.ModelSettings.class))) {
        assertThatThrownBy(
                () ->
                    factory.create().stream(messages(), List.of(), null)
                        .collectList()
                        .block(Duration.ofSeconds(5)))
            .isInstanceOf(RuntimeException.class);
        assertThat(appender.list)
            .extracting(ch.qos.logback.classic.spi.ILoggingEvent::getFormattedMessage)
            .allSatisfy(message -> assertThat(message).doesNotContain("synthetic-secret"));
      } finally {
        logger.detachAppender(appender);
        appender.stop();
        transport.close();
        server.stop(0);
      }
    }
  }

  @Test
  void refusesSameOriginRedirectsForResponses() throws Exception {
    for (String style : List.of("responses")) {
      AtomicInteger targetCalls = new AtomicInteger();
      HttpServer server = server();
      server.createContext(
          "/target",
          e -> {
            targetCalls.incrementAndGet();
            e.sendResponseHeaders(200, -1);
            e.close();
          });
      server.createContext(
          "/v1",
          e -> {
            e.getResponseHeaders()
                .add("Location", "http://127.0.0.1:" + server.getAddress().getPort() + "/target");
            e.sendResponseHeaders(307, -1);
            e.close();
          });
      server.start();
      var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
      try (var factory =
          new AgentModelFactory(
              properties(style, base(server)),
              transport,
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.model.ModelSettings.class))) {
        assertThatThrownBy(
                () ->
                    factory.create().stream(messages(), List.of(), null)
                        .collectList()
                        .block(Duration.ofSeconds(5)))
            .isInstanceOf(RuntimeException.class);
        assertThat(targetCalls).hasValue(0);
      } finally {
        transport.close();
        server.stop(0);
      }
    }
  }

  @Test
  void replaysToolHistoryAfterPlainReasoningWithoutInventingAUserMessage() throws Exception {
    AtomicInteger requests = new AtomicInteger();
    AtomicReference<Map<?, ?>> second = new AtomicReference<>();
    HttpServer server = server();
    server.createContext(
        "/",
        e -> {
          Map<?, ?> request =
              JsonUtils.fromJson(
                  new String(e.getRequestBody().readAllBytes(), StandardCharsets.UTF_8), Map.class);
          String body;
          if (requests.incrementAndGet() == 1) {
            Map<String, Object> call =
                Map.of(
                    "id",
                    "fc_1",
                    "type",
                    "function_call",
                    "call_id",
                    "call_1",
                    "name",
                    "read_document",
                    "arguments",
                    "");
            body =
                event(
                        "response.reasoning_summary_text.delta",
                        Map.of(
                            "delta",
                            "internal reasoning",
                            "item_id",
                            "rs_1",
                            "output_index",
                            0,
                            "summary_index",
                            0))
                    + event("response.output_item.added", Map.of("output_index", 1, "item", call))
                    + event(
                        "response.function_call_arguments.delta",
                        Map.of("output_index", 1, "item_id", "fc_1", "delta", "{}"))
                    + terminal("completed", List.of());
          } else {
            second.set(request);
            body = terminal("completed", List.of());
          }
          byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, bytes.length);
          e.getResponseBody().write(bytes);
          e.close();
        });
    server.start();
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory =
        new AgentModelFactory(
            properties("responses", base(server)),
            transport,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.model.ModelSettings.class))) {
      Model model = factory.create();
      ToolSchema schema = ToolSchema.builder().name("read_document").description("read").build();
      var first =
          model.stream(messages(), List.of(schema), null)
              .collectList()
              .block(Duration.ofSeconds(5));
      List<ContentBlock> content = first.stream().flatMap(r -> r.getContent().stream()).toList();
      var history = new ArrayList<>(messages());
      history.add(Msg.builder().role(MsgRole.ASSISTANT).content(content).build());
      ToolResultBlock result =
          ToolResultBlock.builder()
              .id("call_1")
              .name("read_document")
              .output(List.of(TextBlock.builder().text("document result").build()))
              .build();
      history.add(Msg.builder().role(MsgRole.TOOL).content(List.of(result)).build());
      assertThat(
              model.stream(history, List.of(schema), null)
                  .collectList()
                  .block(Duration.ofSeconds(5)))
          .isNotEmpty();
      assertThat(requests).hasValue(2);
      assertThat(second.get().get("input").toString())
          .contains("function_call", "function_call_output", "document result")
          .doesNotContain("internal reasoning");
    } finally {
      transport.close();
      server.stop(0);
    }
  }

  @Test
  void cancelsBeforeResponseHeadersWithoutCancellingAnotherSubscription() throws Exception {
    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    CountDownLatch disconnected = new CountDownLatch(1);
    AtomicInteger requests = new AtomicInteger();
    HttpServer server = server();
    try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
      server.setExecutor(executor);
      server.createContext(
          "/",
          e -> {
            if (requests.incrementAndGet() == 1) {
              entered.countDown();
              try {
                release.await(3, TimeUnit.SECONDS);
                e.sendResponseHeaders(200, 0);
                for (int i = 0; i < 100; i++) {
                  e.getResponseBody().write(": waiting\n\n".getBytes(StandardCharsets.UTF_8));
                  e.getResponseBody().flush();
                  Thread.sleep(20);
                }
              } catch (IOException closed) {
                disconnected.countDown();
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
              } finally {
                e.close();
              }
            } else {
              byte[] body = terminal("completed", List.of()).getBytes(StandardCharsets.UTF_8);
              e.getResponseHeaders().add("Content-Type", "text/event-stream");
              e.sendResponseHeaders(200, body.length);
              e.getResponseBody().write(body);
              e.close();
            }
          });
      server.start();
      var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
      try (var factory =
          new AgentModelFactory(
              properties("responses", base(server)),
              transport,
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.model.ModelSettings.class))) {
        Model model = factory.create();
        var first =
            model.stream(messages(), List.of(), null).subscribe(ignored -> {}, ignored -> {});
        try {
          assertThat(entered.await(3, TimeUnit.SECONDS)).isTrue();
          first.dispose();
          // 同一模型的另一次订阅使用独立的 Call 集合，不受前一次取消影响。
          assertThat(
                  model.stream(messages(), List.of(), null)
                      .collectList()
                      .block(Duration.ofSeconds(3)))
              .isNotEmpty();
          release.countDown();
          assertThat(disconnected.await(3, TimeUnit.SECONDS)).isTrue();
          assertThat(requests).hasValue(2);
        } finally {
          first.dispose();
          release.countDown();
        }
      } finally {
        transport.close();
        server.stop(0);
      }
    }
  }

  @Configuration(proxyBeanMethods = false)
  @EnableConfigurationProperties(AgentModelProperties.class)
  static class BindingConfiguration {}
}
