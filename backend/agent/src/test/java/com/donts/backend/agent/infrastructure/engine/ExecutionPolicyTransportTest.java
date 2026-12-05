package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ExecutionPolicyTransportTest {
  @Test
  void officialResponsesTransportReceivesOutputOptionAndKeepsUntrustedUsageReserved()
      throws Exception {
    var request = new AtomicReference<Map>();
    var includeUsage = new java.util.concurrent.atomic.AtomicBoolean(true);
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          request.set(
              JsonUtils.fromJson(
                  new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  Map.class));
          var usage =
              Map.of(
                  "input_tokens",
                  31,
                  "output_tokens",
                  17,
                  "total_tokens",
                  48,
                  "input_tokens_details",
                  Map.of("cached_tokens", 5, "cache_write_tokens", 0),
                  "output_tokens_details",
                  Map.of("reasoning_tokens", 7));
          var response =
              new HashMap<String, Object>(
                  Map.of(
                      "id",
                      "r",
                      "created_at",
                      1,
                      "model",
                      "contract",
                      "output",
                      List.of(),
                      "status",
                      "completed"));
          if (includeUsage.get()) response.put("usage", usage);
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
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
      var factory = ModelTestFactory.factory(endpoint);
      var options = new ModelExecutionOptions(null, 20_000, 300);
      var policy =
          new ExecutionPolicySnapshot(
              "owner",
              "task",
              1,
              ExecutionLimits.defaults(),
              "fixture-profile",
              "fixture-version",
              options,
              List.of());
      var lease = RunLease.builder().ownerId("owner").taskId("task").runId("run").build();
      var runInput =
          RunInput.builder()
              .lease(lease)
              .modelId("fixture-profile")
              .modelVersion("fixture-version")
              .policy(policy)
              .build();
      var budgets = mock(TaskBudgetStore.class);
      when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
      var memories = mock(PersonalMemoryStore.class);
      when(memories.recall(lease, null)).thenReturn("偏好中文");
      var middleware =
          new TaskExecutionMiddleware(
              budgets,
              mock(ExecutionHistoryStore.class),
              lease,
              policy,
              null,
              () -> true,
              Schedulers.boundedElastic(),
              memories,
              Set.of(),
              null);
      try (var harness =
          HarnessFactory.create(
              ModelTestFactory.create(factory, runInput),
              new InMemoryAgentStateStore(),
              middleware)) {
        harness
            .streamEvents("test", RuntimeContext.builder().userId("owner").sessionId("run").build())
            .collectList()
            .block(Duration.ofSeconds(10));
      }
      assertThat(request.get())
          .containsEntry("max_output_tokens", 20_000)
          .doesNotContainKey("reasoning");
      assertThat(JsonUtils.toJson(request.get())).contains("偏好中文");
      verify(budgets).reserveModel(eq(lease), anyString(), eq(20_000));
      verify(budgets, never()).settleModel(any(), anyString(), anyInt(), anyInt(), anyInt());
      reset(budgets);
      when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
      includeUsage.set(false);
      try (var harness =
          HarnessFactory.create(
              ModelTestFactory.create(factory, runInput),
              new InMemoryAgentStateStore(),
              middleware)) {
        harness
            .streamEvents(
                "test", RuntimeContext.builder().userId("owner").sessionId("run2").build())
            .collectList()
            .block(Duration.ofSeconds(10));
      }
      verify(budgets).reserveModel(eq(lease), anyString(), eq(20_000));
      verify(budgets, never()).settleModel(any(), anyString(), anyInt(), anyInt(), anyInt());
    } finally {
      server.stop(0);
    }
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(
      longs = {0L, 17L, 4294967296L, 4294967313L, 2147483648L})
  void officialUsageNeverSettlesReservedModelBudget(long outputTokens) throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          var usage =
              Map.of(
                  "input_tokens",
                  31,
                  "output_tokens",
                  outputTokens,
                  "total_tokens",
                  outputTokens + 31,
                  "input_tokens_details",
                  Map.of("cached_tokens", 5, "cache_write_tokens", 0),
                  "output_tokens_details",
                  Map.of("reasoning_tokens", 7));
          var response =
              Map.of(
                  "id",
                  "r",
                  "created_at",
                  1,
                  "model",
                  "contract",
                  "output",
                  List.of(),
                  "status",
                  "completed",
                  "usage",
                  usage);
          byte[] bytes =
              ("data: "
                      + JsonUtils.toJson(Map.of("type", "response.completed", "response", response))
                      + "\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
    try {
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
      var options = new ModelExecutionOptions(null, 20_000, 300);
      var policy =
          new ExecutionPolicySnapshot(
              "owner",
              "task",
              1,
              ExecutionLimits.defaults(),
              "fixture-profile",
              "fixture-version",
              options,
              List.of());
      var lease = RunLease.builder().ownerId("owner").taskId("task").runId("run").build();
      var runInput =
          RunInput.builder()
              .lease(lease)
              .modelId("fixture-profile")
              .modelVersion("fixture-version")
              .policy(policy)
              .build();
      var budgets = mock(TaskBudgetStore.class);
      when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
      var memories = mock(PersonalMemoryStore.class);
      when(memories.recall(lease, null)).thenReturn("");
      var middleware =
          new TaskExecutionMiddleware(
              budgets,
              mock(ExecutionHistoryStore.class),
              lease,
              policy,
              null,
              () -> true,
              Schedulers.boundedElastic(),
              memories,
              Set.of(),
              null);
      var factory = ModelTestFactory.factory(endpoint);
      try (var harness =
          HarnessFactory.create(
              ModelTestFactory.create(factory, runInput),
              new InMemoryAgentStateStore(),
              middleware)) {
        harness
            .streamEvents("test", RuntimeContext.builder().userId("owner").sessionId("run").build())
            .collectList()
            .block(Duration.ofSeconds(10));
      }
      verify(budgets).reserveModel(eq(lease), anyString(), eq(20_000));
      verify(budgets, never()).settleModel(any(), anyString(), anyInt(), anyInt(), anyInt());
    } finally {
      server.stop(0);
    }
  }
}
