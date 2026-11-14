package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.*;
import io.agentscope.core.model.transport.OkHttpTransport;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;

class PersonalModelFactoryTest {
  @Test
  void reasoningHasRoomForVisibleOutputAndStillRequiresARealCompletedTerminal() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          Map<?, ?> request =
              JsonUtils.fromJson(
                  new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  Map.class);
          // 真实失败消耗8192推理token而无正文；真实低推理探针用了11953输出token。
          boolean enough =
              ((Number) request.get("max_output_tokens")).intValue() >= 12000
                  && request.get("reasoning") instanceof Map<?, ?> reasoning
                  && "low".equals(reasoning.get("effort"));
          String status = enough ? "completed" : "incomplete";
          String data =
              "data: "
                  + JsonUtils.toJson(
                      Map.of(
                          "type",
                          "response." + status,
                          "response",
                          Map.of(
                              "id",
                              "r",
                              "created_at",
                              1,
                              "model",
                              "reasoning",
                              "output",
                              List.of(),
                              "status",
                              status,
                              "incomplete_details",
                              enough ? Map.of() : Map.of("reason", "max_output_tokens"))))
                  + "\n\n";
          byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
    var props = new AgentModelProperties();
    props.setEnabled(true);
    props.setAllowLoopbackHttp(true);
    props.setApiKey("synthetic");
    props.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
    props.setModelName("reasoning");
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory = new AgentModelFactory(props, transport, mock(ModelSettings.class))) {
      var model =
          new MeteredModel(
              factory.create(),
              () -> {},
              () -> true,
              reactor.core.scheduler.Schedulers.immediate());
      assertThatCode(
              () ->
                  model.stream(
                          List.of(Msg.builder().role(MsgRole.USER).textContent("diagram").build()),
                          List.of(),
                          null)
                      .blockLast(Duration.ofSeconds(8)))
          .doesNotThrowAnyException();
    } finally {
      transport.close();
      server.stop(0);
    }
  }

  @Test
  void taskUsesPinnedOwnerVersionWhileNewTasksSeeReplacementAndKeyNeverReachesBody()
      throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var count = new AtomicInteger();
    var body = new AtomicReference<String>();
    server.createContext(
        "/v1/responses",
        exchange -> {
          count.incrementAndGet();
          assertThat(exchange.getRequestHeaders().getFirst("Authorization"))
              .isEqualTo("Bearer old-synthetic-key");
          body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          var response =
              Map.of(
                  "id",
                  "r",
                  "created_at",
                  1,
                  "model",
                  "old-model",
                  "output",
                  List.of(),
                  "status",
                  "completed",
                  "usage",
                  Map.of(
                      "input_tokens",
                      1,
                      "output_tokens",
                      1,
                      "total_tokens",
                      2,
                      "input_tokens_details",
                      Map.of("cached_tokens", 0),
                      "output_tokens_details",
                      Map.of("reasoning_tokens", 0)));
          byte[] bytes =
              ("data: "
                      + JsonUtils.toJson(Map.of("type", "response.completed", "response", response))
                      + "\n\ndata: [DONE]\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
    var properties = new AgentModelProperties();
    properties.setEnabled(true);
    properties.setAllowLoopbackHttp(true);
    var settings = mock(ModelSettings.class);
    var old =
        ModelConfiguration.builder()
            .id(UUID.randomUUID().toString())
            .ownerId("owner")
            .revision(1)
            .baseUrl("http://127.0.0.1:" + server.getAddress().getPort() + "/v1")
            .modelName("old-model")
            .enabled(true)
            .credential("cipher")
            .build();
    var current =
        old.toBuilder().id(UUID.randomUUID().toString()).revision(2).modelName("new-model").build();
    when(settings.current("owner")).thenReturn(Optional.of(current));
    when(settings.pinned("owner", old.id())).thenReturn(Optional.of(old));
    when(settings.pinned("other", old.id())).thenReturn(Optional.empty());
    when(settings.storageAvailable()).thenReturn(true);
    when(settings.key(old)).thenReturn("old-synthetic-key");
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory = new AgentModelFactory(properties, transport, settings)) {
      assertThat(factory.binding("owner").name()).isEqualTo("new-model");
      var lease =
          ExecutionLease.builder()
              .ownerId("owner")
              .modelId(old.id())
              .modelVersion(old.id())
              .build();
      factory.create(lease).stream(
              List.of(Msg.builder().role(MsgRole.USER).textContent("hello").build()),
              List.of(),
              null)
          .collectList()
          .block(Duration.ofSeconds(8));
      assertThat(count).hasValue(1);
      assertThat(body.get()).contains("old-model").doesNotContain("old-synthetic-key");
      assertThatThrownBy(() -> factory.create(lease.toBuilder().ownerId("other").build()))
          .isInstanceOf(RuntimeException.class);
      assertThat(count).hasValue(1);
    } finally {
      transport.close();
      server.stop(0);
    }
  }

  @Test
  void rootBaseUrlsWithAndWithoutTrailingSlashReachResponses() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var calls = new AtomicInteger();
    server.createContext(
        "/responses",
        exchange -> {
          calls.incrementAndGet();
          byte[] bytes =
              ("data: "
                      + JsonUtils.toJson(
                          Map.of(
                              "type",
                              "response.completed",
                              "response",
                              Map.of(
                                  "id",
                                  "root",
                                  "created_at",
                                  1,
                                  "model",
                                  "root-model",
                                  "output",
                                  List.of(),
                                  "status",
                                  "completed")))
                      + "\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
    var properties = new AgentModelProperties();
    properties.setEnabled(true);
    properties.setAllowLoopbackHttp(true);
    var settings = mock(ModelSettings.class);
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    try (var factory = new AgentModelFactory(properties, transport, settings)) {
      for (String suffix : List.of("", "/")) {
        var config =
            ModelConfiguration.builder()
                .id(UUID.randomUUID().toString())
                .ownerId("owner")
                .revision(1)
                .baseUrl("http://127.0.0.1:" + server.getAddress().getPort() + suffix)
                .modelName("root-model")
                .enabled(true)
                .credential("cipher")
                .build();
        when(settings.pinned("owner", config.id())).thenReturn(Optional.of(config));
        when(settings.key(config)).thenReturn("synthetic-key");
        var lease =
            ExecutionLease.builder()
                .ownerId("owner")
                .modelId(config.id())
                .modelVersion(config.id())
                .build();
        factory.create(lease).stream(
                List.of(Msg.builder().role(MsgRole.USER).textContent("hello").build()),
                List.of(),
                null)
            .collectList()
            .block(Duration.ofSeconds(8));
      }
      assertThat(calls).hasValue(2);
    } finally {
      transport.close();
      server.stop(0);
    }
  }
}
