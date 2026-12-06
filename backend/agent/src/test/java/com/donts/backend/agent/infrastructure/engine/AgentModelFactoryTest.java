package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.agent.accumulator.ToolCallsAccumulator;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

class AgentModelFactoryTest {
  @Test
  void usesOfficialPublicBuilder() {
    var factory = ModelTestFactory.factory("http://127.0.0.1:1/v1");
    var model = ModelTestFactory.create(factory);
    assertThat(model)
        .isExactlyInstanceOf(
            io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    assertThat(model.supportsNativeStructuredOutput()).isTrue();
    assertThat(model.supportsNativeStructuredOutputWithTools()).isTrue();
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
  void deploymentPropertiesOnlyProvideNetworkAndReviewPolicy() throws Exception {
    var properties = new AgentModelProperties();
    assertThat(properties.allowsLoopbackHttp()).isFalse();
    assertThat(
            java.beans.Introspector.getBeanInfo(AgentModelProperties.class)
                .getPropertyDescriptors())
        .extracting(java.beans.PropertyDescriptor::getName)
        .doesNotContain("baseUrl", "apiKey", "modelName", "apiStyle", "reasoningSummary");
  }

  @Test
  void readsOfficialTerminalUsageWithCompleteCounters() throws Exception {
    for (boolean multiline : List.of(false, true)) {
      HttpServer server = server();
      server.createContext(
          "/",
          e -> {
            var details = new LinkedHashMap<String, Object>();
            details.put("cached_tokens", 0);
            details.put("cache_write_tokens", 7);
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
      try {
        var factory = ModelTestFactory.factory(base(server));
        Model metered = ModelTestFactory.create(factory);
        var responses =
            metered.stream(messages(), List.of(), null).collectList().block(Duration.ofSeconds(5));
        assertThat(responses.getLast().getFinishReason()).isEqualTo("completed");
        assertThat(
                responses.stream()
                    .flatMap(r -> r.getContent().stream())
                    .filter(TextBlock.class::isInstance)
                    .map(b -> ((TextBlock) b).getText())
                    .toList())
            .contains("回答");
        assertThat(responses.getLast().getUsage().getOutputTokens()).isEqualTo(13);
        assertThat(responses.getLast().getUsage().getCacheCreationTokens()).isEqualTo(7);
      } finally {

        server.stop(0);
      }
    }
  }

  @Test
  void officialSdkAcceptsMissingCacheWriteCounter() throws Exception {
    HttpServer server = server();
    server.createContext(
        "/v1/responses",
        e -> {
          e.getRequestBody().readAllBytes();
          var call =
              Map.<String, Object>of(
                  "id",
                  "fc_1",
                  "type",
                  "function_call",
                  "call_id",
                  "call_1",
                  "name",
                  "read_test",
                  "arguments",
                  "");
          var usage =
              Map.of(
                  "input_tokens",
                  11,
                  "output_tokens",
                  13,
                  "total_tokens",
                  24,
                  "input_tokens_details",
                  Map.of("cached_tokens", 4),
                  "output_tokens_details",
                  Map.of("reasoning_tokens", 9));
          var response =
              Map.of(
                  "id",
                  "resp_1",
                  "created_at",
                  1,
                  "model",
                  "fixture",
                  "output",
                  List.of(),
                  "status",
                  "completed",
                  "usage",
                  usage);
          String body =
              event("response.output_item.added", Map.of("output_index", 0, "item", call))
                  + event(
                      "response.function_call_arguments.delta",
                      Map.of("output_index", 0, "item_id", "fc_1", "delta", "{}"))
                  + event("response.completed", Map.of("response", response));
          byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, bytes.length);
          e.getResponseBody().write(bytes);
          e.close();
        });
    server.start();
    try {
      Model model = ModelTestFactory.create(ModelTestFactory.factory(base(server)));
      var responses =
          model.stream(messages(), List.of(), null).collectList().block(Duration.ofSeconds(5));
      assertThat(responses).isNotEmpty();
      assertThat(responses.getLast().getFinishReason()).isEqualTo("completed");
      ToolCallsAccumulator calls = new ToolCallsAccumulator();
      responses.stream()
          .flatMap(response -> response.getContent().stream())
          .filter(ToolUseBlock.class::isInstance)
          .map(ToolUseBlock.class::cast)
          .forEach(calls::add);
      assertThat(calls.buildAllToolCalls())
          .singleElement()
          .satisfies(
              call -> {
                assertThat(call.getName()).isEqualTo("read_test");
                assertThat(call.getInput()).isEmpty();
              });
      assertThat(responses.getLast().getUsage().getOutputTokens()).isEqualTo(13);
      assertThat(responses.getLast().getUsage().getCacheCreationTokens()).isZero();
    } finally {
      server.stop(0);
    }
  }

  @Test
  void officialSdkAcceptsNullCacheWriteCounter() throws Exception {
    HttpServer server = server();
    server.createContext(
        "/v1/responses",
        e -> {
          e.getRequestBody().readAllBytes();
          var call =
              Map.<String, Object>of(
                  "id",
                  "fc_1",
                  "type",
                  "function_call",
                  "call_id",
                  "call_1",
                  "name",
                  "read_test",
                  "arguments",
                  "");
          var usage =
              Map.of(
                  "input_tokens",
                  11,
                  "output_tokens",
                  13,
                  "total_tokens",
                  24,
                  "input_tokens_details",
                  new java.util.HashMap<String, Object>() {
                    {
                      put("cached_tokens", 4);
                      put("cache_write_tokens", null);
                    }
                  },
                  "output_tokens_details",
                  Map.of("reasoning_tokens", 9));
          var response =
              Map.of(
                  "id",
                  "resp_1",
                  "created_at",
                  1,
                  "model",
                  "fixture",
                  "output",
                  List.of(),
                  "status",
                  "completed",
                  "usage",
                  usage);
          String body =
              event("response.output_item.added", Map.of("output_index", 0, "item", call))
                  + event(
                      "response.function_call_arguments.delta",
                      Map.of("output_index", 0, "item_id", "fc_1", "delta", "{}"))
                  + event("response.completed", Map.of("response", response));
          byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, bytes.length);
          e.getResponseBody().write(bytes);
          e.close();
        });
    server.start();
    try {
      Model model = ModelTestFactory.create(ModelTestFactory.factory(base(server)));
      var responses =
          model.stream(messages(), List.of(), null).collectList().block(Duration.ofSeconds(5));
      assertThat(responses).isNotEmpty();
      assertThat(responses.getLast().getFinishReason()).isEqualTo("completed");
      ToolCallsAccumulator calls = new ToolCallsAccumulator();
      responses.stream()
          .flatMap(response -> response.getContent().stream())
          .filter(ToolUseBlock.class::isInstance)
          .map(ToolUseBlock.class::cast)
          .forEach(calls::add);
      assertThat(calls.buildAllToolCalls())
          .singleElement()
          .satisfies(
              call -> {
                assertThat(call.getName()).isEqualTo("read_test");
                assertThat(call.getInput()).isEmpty();
              });
      assertThat(responses.getLast().getUsage().getOutputTokens()).isEqualTo(13);
      assertThat(responses.getLast().getUsage().getCacheCreationTokens()).isZero();
    } finally {
      server.stop(0);
    }
  }

  @Test
  void officialSdkDefaultsMalformedOptionalCounterWithoutAuthenticatingUsage() throws Exception {
    for (Object invalid : List.of("invalid")) {
      HttpServer server = server();
      server.createContext(
          "/v1/responses",
          e -> {
            e.getRequestBody().readAllBytes();
            var usage =
                Map.of(
                    "input_tokens",
                    11,
                    "output_tokens",
                    13,
                    "total_tokens",
                    24,
                    "input_tokens_details",
                    Map.of("cached_tokens", 4, "cache_write_tokens", invalid),
                    "output_tokens_details",
                    Map.of("reasoning_tokens", 9));
            var response =
                Map.of(
                    "id",
                    "resp_1",
                    "created_at",
                    1,
                    "model",
                    "fixture",
                    "output",
                    List.of(),
                    "status",
                    "completed",
                    "usage",
                    usage);
            byte[] bytes =
                event("response.completed", Map.of("response", response))
                    .getBytes(StandardCharsets.UTF_8);
            e.getResponseHeaders().add("Content-Type", "text/event-stream");
            e.sendResponseHeaders(200, bytes.length);
            e.getResponseBody().write(bytes);
            e.close();
          });
      server.start();
      try {
        Model model = ModelTestFactory.create(ModelTestFactory.factory(base(server)));
        var response = model.stream(messages(), List.of(), null).blockLast(Duration.ofSeconds(5));
        assertThat(response.getFinishReason()).isEqualTo("completed");
        assertThat(response.getUsage().getInputTokens()).isEqualTo(11);
        assertThat(response.getUsage().getOutputTokens()).isEqualTo(13);
        // 官方把不可解析的可选细项视为零；产品另按未知用量保留预留，不将零当作可信统计。
        assertThat(response.getUsage().getCacheCreationTokens()).isZero();
      } finally {
        server.stop(0);
      }
    }
  }

  @Test
  void requestReasoningEffortUsesResponsesNativeField() throws Exception {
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

      try {
        var factory = ModelTestFactory.factory(base(server));
        assertThat(
                ModelTestFactory.create(factory).stream(
                        messages(),
                        List.of(),
                        GenerateOptions.builder().maxTokens(2048).reasoningEffort("none").build())
                    .collectList()
                    .block(Duration.ofSeconds(5)))
            .isNotEmpty();
        assertThat(request.get().get("reasoning")).isEqualTo(Map.of("effort", "none"));
      } finally {

        server.stop(0);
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
    try {
      var factory = ModelTestFactory.factory(base(server));
      Model model = ModelTestFactory.create(factory);
      var responses =
          model.stream(messages(), List.of(), null).collectList().block(Duration.ofSeconds(5));
      assertThat(
              responses.stream()
                  .flatMap(r -> r.getContent().stream())
                  .filter(TextBlock.class::isInstance)
                  .map(TextBlock.class::cast)
                  .map(TextBlock::getText))
          .containsExactly("你好");
      assertThat(responses.getLast().getFinishReason()).isEqualTo("completed");
      assertThat(request.get().get("store")).isEqualTo(false);
      assertThat(request.get().get("stream")).isEqualTo(true);
      assertThat(request.get().containsKey("previous_response_id")).isFalse();
      assertThat(((Number) request.get().get("max_output_tokens")).intValue()).isEqualTo(16384);
      assertThat(request.get().get("input").toString())
          .contains("earlier question", "earlier answer", "current question");
      assertThat(request.get().get("tools")).isNull();
    } finally {

      server.stop(0);
    }
  }

  @Test
  void streamsSplitToolCallsForNativeAccumulation() throws Exception {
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
    try {
      var factory = ModelTestFactory.factory(base(server));
      Model metered = ModelTestFactory.create(factory);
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
      assertThat(responses.getLast().getFinishReason()).isEqualTo("completed");
      assertThat(request.get().get("tools").toString())
          .contains("function", "choose_task_kind")
          .doesNotContain("web_search", "code_interpreter", "image_generation", "tool_search");
      assertThat(request.get().get("tool_choice").toString()).contains("choose_task_kind");
    } finally {

      server.stop(0);
    }
  }

  @Test
  void officialProviderErrorsAreNotRetriedByTheApplication() throws Exception {
    for (String kind : List.of("error", "failed", "http")) {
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
      PrintStream old = System.err;
      ByteArrayOutputStream logs = new ByteArrayOutputStream();
      try (var captured = new PrintStream(logs, true, StandardCharsets.UTF_8)) {
        var factory = ModelTestFactory.factory(base(server));
        System.setErr(captured);
        Model metered = ModelTestFactory.create(factory);
        assertThatThrownBy(
                () ->
                    metered.stream(messages(), List.of(), null)
                        .collectList()
                        .block(Duration.ofSeconds(5)))
            .isInstanceOf(RuntimeException.class)
            .hasStackTraceContaining("Exception");
        assertThat(requests).hasValue(1);

      } finally {
        System.setErr(old);

        server.stop(0);
      }
    }
  }

  @Test
  void timesOutAStalledStreamAndCancelsTheSubscription() throws Exception {
    CountDownLatch connected = new CountDownLatch(1);
    CountDownLatch disconnected = new CountDownLatch(1);
    HttpServer server = server();
    server.createContext(
        "/",
        e -> {
          e.getResponseHeaders().add("Content-Type", "text/event-stream");
          e.sendResponseHeaders(200, 0);
          connected.countDown();
          try {
            for (int i = 0; i < 500; i++) {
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
    try {
      var factory = ModelTestFactory.factory(base(server));
      ExecutionConfig config =
          ExecutionConfig.builder().maxAttempts(1).timeout(Duration.ofSeconds(2)).build();
      GenerateOptions options = GenerateOptions.builder().executionConfig(config).build();
      var response =
          ModelTestFactory.create(factory).stream(messages(), List.of(), options)
              .collectList()
              .toFuture();
      assertThat(connected.await(5, TimeUnit.SECONDS)).as("provider received request").isTrue();
      assertThatThrownBy(() -> response.get(6, TimeUnit.SECONDS))
          .isInstanceOf(ExecutionException.class);
      assertThat(disconnected.await(3, TimeUnit.SECONDS))
          .as("timeout closes provider socket")
          .isTrue();
    } finally {

      server.stop(0);
    }
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(booleans = {false, true})
  void nativeToolHistoryUsesOfficialReasoningReplay(boolean encrypted) throws Exception {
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
                    + terminal(
                        "completed",
                        encrypted
                            ? List.of(
                                Map.of(
                                    "id",
                                    "rs_1",
                                    "type",
                                    "reasoning",
                                    "summary",
                                    List.of(),
                                    "encrypted_content",
                                    "synthetic-encrypted"))
                            : List.of());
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
    try {
      var factory = ModelTestFactory.factory(base(server));
      Model model = ModelTestFactory.create(factory);
      ToolSchema schema = ToolSchema.builder().name("read_document").description("read").build();
      var first =
          model.stream(messages(), List.of(schema), null)
              .collectList()
              .block(Duration.ofSeconds(5));
      var reasoning = new io.agentscope.core.agent.accumulator.ReasoningContext("DontsKb");
      first.forEach(reasoning::processChunk);
      var history = new ArrayList<>(messages());
      history.add(reasoning.buildFinalMessage());
      ToolResultBlock result =
          ToolResultBlock.builder()
              .id("call_1")
              .name("read_document")
              .output(List.of(TextBlock.builder().text("document result").build()))
              .build();
      history.add(Msg.builder().role(MsgRole.TOOL).content(List.of(result)).build());
      if (encrypted) {
        assertThat(
                model.stream(history, List.of(schema), null)
                    .collectList()
                    .block(Duration.ofSeconds(5)))
            .isNotEmpty();
        assertThat(requests).hasValue(2);
        assertThat(second.get().get("input").toString())
            .contains(
                "function_call",
                "function_call_output",
                "document result",
                "synthetic-encrypted",
                "reasoning");
      } else {
        assertThatThrownBy(
                () ->
                    model.stream(history, List.of(schema), null)
                        .collectList()
                        .block(Duration.ofSeconds(5)))
            .hasMessageContaining("encrypted_content");
        assertThat(requests).hasValue(1);
      }
    } finally {

      server.stop(0);
    }
  }

  @Test
  void routesOfficialOpenAiResponsesThroughProxyAndRejectsNonOfficialOpenAiWithUseProxy()
      throws Exception {
    HttpServer proxyServer = server();
    var path = new AtomicReference<String>();
    var proxyAuth = new AtomicReference<String>();
    var upstreamAuth = new AtomicReference<String>();
    proxyServer.createContext(
        "/openai/v1/responses",
        exchange -> {
          path.set(exchange.getRequestURI().toString());
          proxyAuth.set(exchange.getRequestHeaders().getFirst("X-Proxy-Authorization"));
          upstreamAuth.set(exchange.getRequestHeaders().getFirst("Authorization"));
          String body =
              event(
                      "response.output_text.delta",
                      Map.of(
                          "delta",
                          "proxied-ok",
                          "item_id",
                          "msg_1",
                          "output_index",
                          0,
                          "content_index",
                          0))
                  + terminal("completed", List.of());
          byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    proxyServer.start();
    try {
      var proxy =
          new com.donts.backend.common.net.OutboundProxyConfig(
              "http://127.0.0.1:" + proxyServer.getAddress().getPort(), "worker-secret");
      var openAiConfig =
          com.donts.backend.agent.application.model.dto.ModelConfiguration.builder()
              .id("model-1")
              .ownerId("owner-1")
              .revision(1L)
              .apiStyle("responses")
              .baseUrl("https://api.openai.com/v1")
              .modelName("gpt-5.4")
              .enabled(true)
              .useProxy(true)
              .reasoningSummary(false)
              .providerVersionId("pv-1")
              .credentialBinding("bind-1")
              .build();
      Model model =
          com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory.buildModel(
              openAiConfig,
              "sk-openai-synthetic",
              256,
              null,
              null,
              Duration.ofSeconds(5),
              owner -> Optional.of(proxy));
      var chunks =
          model.stream(messages(), List.of(), null).collectList().block(Duration.ofSeconds(5));
      assertThat(chunks).isNotEmpty();
      assertThat(chunks.getLast().getFinishReason()).isEqualTo("completed");
      assertThat(path.get()).isEqualTo("/openai/v1/responses");
      assertThat(proxyAuth.get()).isEqualTo("Bearer worker-secret");
      assertThat(upstreamAuth.get()).isEqualTo("Bearer sk-openai-synthetic");

      // Missing account proxy config fails closed.
      assertThatThrownBy(
              () ->
                  com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory.buildModel(
                      openAiConfig,
                      "sk-openai-synthetic",
                      256,
                      null,
                      null,
                      Duration.ofSeconds(5),
                      owner -> Optional.empty()))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);

      // Non-OpenAI OpenAI-compatible host with useProxy=true fails closed (defense in depth).
      var openRouterConfig =
          openAiConfig.toBuilder().baseUrl("https://openrouter.ai/api/v1").build();
      assertThatThrownBy(
              () ->
                  com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory.buildModel(
                      openRouterConfig,
                      "sk-openrouter",
                      256,
                      null,
                      null,
                      Duration.ofSeconds(5),
                      owner -> Optional.of(proxy)))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    } finally {
      proxyServer.stop(0);
    }
  }

  @Configuration(proxyBeanMethods = false)
  @EnableConfigurationProperties(AgentModelProperties.class)
  static class BindingConfiguration {}
}
