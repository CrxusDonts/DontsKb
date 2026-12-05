package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelTokenUsage;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.model.ModelRequestObservation;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.GenerateOptions;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.slf4j.LoggerFactory;

class ModelRequestObservationTest {
  private static final RunLease LEASE =
      RunLease.builder().ownerId("owner").taskId("task").runId("run").build();

  enum GeminiFixture {
    TERMINAL,
    MISSING_CACHED,
    NO_THINKING_OR_CACHED,
    NO_THINKING_WITHOUT_TOTAL,
    THINKING_ONLY,
    USAGE_AFTER_TERMINAL,
    MISSING_TERMINAL_USAGE,
    MISSING_THINKING,
    INCONSISTENT_TOTAL,
    OVER_CAP,
    TRUNCATED,
    SETTLEMENT_ERROR,
    LATE_TERMINAL,
    PROMPT_FILTERED
  }

  @ParameterizedTest
  @EnumSource(GeminiFixture.class)
  void observesGeminiWireAndSettlesOnlyTrustworthyTerminalUsage(GeminiFixture fixture)
      throws Exception {
    var request = new AtomicReference<String>();
    var server = AgentModelFactoryTest.server();
    var packet = new HashMap<String, Object>();
    packet.put("responseId", "fixture-private-response");
    packet.put("modelVersion", "fixture-private-version");
    String finish =
        switch (fixture) {
          case TRUNCATED, SETTLEMENT_ERROR -> "MAX_TOKENS";
          case PROMPT_FILTERED -> "SAFETY";
          default -> "STOP";
        };
    if (fixture == GeminiFixture.PROMPT_FILTERED) {
      packet.put("promptFeedback", Map.of("blockReason", finish));
    } else {
      packet.put("candidates", List.of(Map.of("finishReason", finish)));
    }
    int candidateCount = fixture == GeminiFixture.OVER_CAP ? 600 : 17;
    var usage =
        new HashMap<>(
            Map.of(
                "promptTokenCount", 31,
                "candidatesTokenCount", candidateCount,
                "thoughtsTokenCount", 7,
                "cachedContentTokenCount", 5,
                "totalTokenCount", 31 + candidateCount + 7));
    if (fixture == GeminiFixture.MISSING_THINKING) {
      usage.remove("thoughtsTokenCount");
    } else if (fixture == GeminiFixture.MISSING_CACHED) {
      usage.remove("cachedContentTokenCount");
    } else if (fixture == GeminiFixture.NO_THINKING_OR_CACHED) {
      usage.put("promptTokenCount", 12_000);
      usage.put("candidatesTokenCount", 400);
      usage.remove("thoughtsTokenCount");
      usage.remove("cachedContentTokenCount");
      usage.put("totalTokenCount", 12_400);
    } else if (fixture == GeminiFixture.NO_THINKING_WITHOUT_TOTAL) {
      usage.put("promptTokenCount", 12_000);
      usage.put("candidatesTokenCount", 400);
      usage.remove("thoughtsTokenCount");
      usage.remove("cachedContentTokenCount");
      usage.remove("totalTokenCount");
    } else if (fixture == GeminiFixture.THINKING_ONLY) {
      usage.put("promptTokenCount", 12_000);
      usage.remove("candidatesTokenCount");
      usage.put("thoughtsTokenCount", 250);
      usage.remove("cachedContentTokenCount");
      usage.put("totalTokenCount", 12_250);
    } else if (fixture == GeminiFixture.INCONSISTENT_TOTAL) {
      usage.put("totalTokenCount", 900);
    }
    String body;
    if (fixture == GeminiFixture.MISSING_TERMINAL_USAGE
        || fixture == GeminiFixture.USAGE_AFTER_TERMINAL) {
      Map<String, Object> usageOnly = Map.of("usageMetadata", usage);
      body = event(packet) + event(usageOnly);
      if (fixture == GeminiFixture.MISSING_TERMINAL_USAGE) {
        body = event(usageOnly) + event(packet);
      }
    } else {
      if (fixture != GeminiFixture.PROMPT_FILTERED) {
        packet.put("usageMetadata", usage);
      }
      body = event(packet);
      if (fixture == GeminiFixture.LATE_TERMINAL) {
        body += event(Map.of("candidates", List.of(Map.of("finishReason", "MAX_TOKENS"))));
      }
    }
    String response = body;
    server.createContext(
        "/",
        exchange -> {
          request.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.getResponseHeaders().add("x-goog-request-id", "fixture-private-request");
          exchange.sendResponseHeaders(200, bytes.length);
          try (var output = exchange.getResponseBody()) {
            output.write(bytes);
          }
        });
    var logs = new ListAppender<ILoggingEvent>();
    var logger = (Logger) LoggerFactory.getLogger(ModelRequestObservation.class);
    logs.start();
    logger.addAppender(logs);
    server.start();
    try {
      var config =
          ModelConfiguration.builder()
              .ownerId("owner")
              .id("version")
              .revision(1)
              .enabled(true)
              .credential("cipher")
              .apiStyle("gemini")
              .modelName("fixture-private-model")
              .baseUrl(AgentModelFactoryTest.base(server))
              .build();
      var selections = mock(TaskModelSelections.class);
      var binding = binding("gemini");
      when(selections.beginRequest(eq(LEASE), anyString(), eq(false))).thenReturn(binding);
      if (fixture == GeminiFixture.SETTLEMENT_ERROR) {
        doThrow(new IllegalStateException("private settlement database detail"))
            .when(selections)
            .settle(eq(LEASE), eq("request"), any());
      }
      var target =
          new SelectedTaskModel(
              selections, ModelTestFactory.factory(config, "secret-fixture"), LEASE);
      target.setModelGate(new AgentModelGate());
      var callerOptions =
          GenerateOptions.builder().maxTokens(6000).maxCompletionTokens(9000).build();
      var history =
          List.of(Msg.builder().role(MsgRole.USER).textContent("private fixture input").build());
      var execution = target.stream(history, List.of(), callerOptions).collectList();
      Reason expected =
          switch (fixture) {
            case TRUNCATED, SETTLEMENT_ERROR -> Reason.MAX_TOKENS;
            case PROMPT_FILTERED -> Reason.CONTENT_FILTERED;
            case LATE_TERMINAL -> Reason.PROVIDER_INCOMPLETE;
            default -> null;
          };
      if (expected != null) {
        assertThatThrownBy(() -> execution.block(Duration.ofSeconds(6)))
            .isInstanceOfSatisfying(
                IncompleteModelOutputException.class,
                error -> {
                  assertThat(error.getReason()).isEqualTo(expected);
                  assertThat(error.isUsageSettlementFailed())
                      .isEqualTo(fixture == GeminiFixture.SETTLEMENT_ERROR);
                  assertThat(error).hasMessage("Model output did not complete");
                  assertThat(error.getSuppressed())
                      .noneMatch(
                          detail ->
                              detail.toString().contains("private settlement database detail"));
                });
      } else {
        execution.block(Duration.ofSeconds(6));
      }
      assertThat(
              JsonUtils.fromJson(request.get(), tools.jackson.databind.JsonNode.class)
                  .path("generationConfig")
                  .path("maxOutputTokens")
                  .intValue())
          .isEqualTo(512);
      if (fixture == GeminiFixture.MISSING_CACHED) {
        verify(selections).settle(LEASE, "request", new ModelTokenUsage(31, candidateCount + 7, 0));
      } else if (fixture == GeminiFixture.NO_THINKING_OR_CACHED
          || fixture == GeminiFixture.NO_THINKING_WITHOUT_TOTAL) {
        verify(selections).settle(LEASE, "request", new ModelTokenUsage(12_000, 400, 0));
      } else if (fixture == GeminiFixture.THINKING_ONLY) {
        verify(selections).settle(LEASE, "request", new ModelTokenUsage(12_000, 250, 0));
      } else if (fixture == GeminiFixture.TERMINAL
          || fixture == GeminiFixture.USAGE_AFTER_TERMINAL
          || fixture == GeminiFixture.OVER_CAP
          || fixture == GeminiFixture.TRUNCATED
          || fixture == GeminiFixture.SETTLEMENT_ERROR) {
        verify(selections).settle(LEASE, "request", new ModelTokenUsage(31, candidateCount + 7, 5));
      } else {
        verify(selections, never()).settle(any(), anyString(), any());
      }
      assertThat(logs.list).hasSize(1);
      assertThat(logs.list.getFirst().getFormattedMessage())
          .contains("serializedCap=512", "terminal=" + finish, "httpStatus=200", "outcome=")
          .doesNotContain(
              "secret-fixture",
              "private fixture input",
              "127.0.0.1",
              "fixture-private",
              "private settlement database detail");
      if (fixture == GeminiFixture.SETTLEMENT_ERROR) {
        assertThat(logs.list.getFirst().getFormattedMessage())
            .contains("settlement=settlement_failed");
      }
      if (fixture == GeminiFixture.OVER_CAP) {
        assertThat(logs.list.getFirst().getFormattedMessage()).contains("overCap=true");
      }
    } finally {
      logger.detachAppender(logs);
      logs.stop();
      server.stop(0);
    }
  }

  @org.junit.jupiter.api.Test
  void capturesResponsesCapInFixtureAndSettlesObservedResponsesUsage() throws Exception {
    var request = new AtomicReference<String>();
    var server = AgentModelFactoryTest.server();
    server.createContext(
        "/v1/responses",
        exchange -> {
          request.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          var usage =
              Map.of(
                  "input_tokens",
                  31,
                  "output_tokens",
                  17,
                  "total_tokens",
                  48,
                  "input_tokens_details",
                  Map.of(),
                  "output_tokens_details",
                  Map.of());
          var response =
              Map.of(
                  "id",
                  "fixture-private-response",
                  "created_at",
                  1,
                  "model",
                  "fixture-private-model",
                  "output",
                  List.of(),
                  "status",
                  "completed",
                  "usage",
                  usage);
          byte[] bytes =
              AgentModelFactoryTest.event("response.completed", Map.of("response", response))
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          try (var output = exchange.getResponseBody()) {
            output.write(bytes);
          }
        });
    var logs = new ListAppender<ILoggingEvent>();
    var logger = (Logger) LoggerFactory.getLogger(ModelRequestObservation.class);
    logs.start();
    logger.addAppender(logs);
    server.start();
    try {
      var selections = mock(TaskModelSelections.class);
      var binding = binding("responses");
      when(selections.beginRequest(eq(LEASE), anyString(), eq(false))).thenReturn(binding);
      var factory = ModelTestFactory.factory(AgentModelFactoryTest.base(server));
      var target = new SelectedTaskModel(selections, factory, LEASE);
      target.setModelGate(new AgentModelGate());
      var callerOptions = GenerateOptions.builder().maxCompletionTokens(9000).build();
      var history =
          List.of(Msg.builder().role(MsgRole.USER).textContent("private fixture input").build());
      target.stream(history, List.of(), callerOptions).collectList().block(Duration.ofSeconds(6));
      assertThat(
              JsonUtils.fromJson(request.get(), tools.jackson.databind.JsonNode.class)
                  .path("max_output_tokens")
                  .intValue())
          .isEqualTo(512);
      verify(selections).settle(LEASE, "request", new ModelTokenUsage(31, 17, 0));
      assertThat(logs.list).hasSize(1);
      assertThat(logs.list.getFirst().getFormattedMessage())
          .contains(
              "boundCap=512",
              "serializedCap=null",
              "terminal=completed",
              "settlement=settled",
              "usageSource=sdk_normalized",
              "thinkingTokens=null",
              "cachedInputTokens=0");
    } finally {
      logger.detachAppender(logs);
      logs.stop();
      server.stop(0);
    }
  }

  private static ModelRequestBinding binding(String provider) {
    return ModelRequestBinding.builder()
        .ownerId("owner")
        .taskId("task")
        .runId("run")
        .requestId("request")
        .options(new ModelExecutionOptions(null, 512, 30))
        .remaining(new ExecutionBudgetRemaining(60_000, 10))
        .model(
            new ModelView(
                "profile",
                "fixture",
                "gemini".equals(provider) ? "version" : "fixture-version",
                true,
                provider))
        .dispatchAllowed(true)
        .build();
  }

  private static String event(Map<String, Object> fields) {
    return "data: " + JsonUtils.toJson(fields) + "\n\n";
  }
}
