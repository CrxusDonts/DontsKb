package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.net.InetSocketAddress;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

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
    var summary = config().toBuilder().reasoningSummary(true).useProxy(false).build();
    var gemini = config().toBuilder().useProxy(false).build();
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    unknown, "x", 512, null, null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    summary, "x", 512, null, null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                AgentModelFactory.buildModel(
                    gemini, "x", 512, "high", null, Duration.ofSeconds(5), resolver))
        .isInstanceOf(RuntimeException.class);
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

  @Test
  @EnabledIfEnvironmentVariable(named = "RUN_GEMINI_REAL_TEST", matches = "true")
  void realConversationTurnSchema() throws Exception {
    var field =
        com.donts.backend.agent.infrastructure.engine.model.AgentScopeConversationTurn.class
            .getDeclaredField("SCHEMA");
    field.setAccessible(true);
    var schema = (ToolSchema) field.get(null);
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
    var options =
        GenerateOptions.builder().toolChoice(new ToolChoice.Specific(schema.getName())).build();
    var results =
        model.stream(List.of(user()), List.of(schema), options)
            .collectList()
            .block(Duration.ofSeconds(100));
    assertThat(results).isNotNull();
    assertThat(
            results.stream()
                .flatMap(r -> r.getContent().stream())
                .filter(ToolUseBlock.class::isInstance)
                .toList())
        .isNotEmpty();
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
