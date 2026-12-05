package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.*;
import io.agentscope.core.model.GenerateOptions;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class SelectedModelTransportTest {
  @Test
  void switchingWhileAIsInFlightSendsBNextAndPreservesToolAndImageContent() throws Exception {
    var enteredA = new CountDownLatch(1);
    var releaseA = new CountDownLatch(1);
    var requests = new ConcurrentHashMap<String, String>();
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var executor = Executors.newCachedThreadPool();
    server.setExecutor(executor);
    server.createContext(
        "/responses",
        exchange -> {
          String json =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          Map<?, ?> parsed = JsonUtils.fromJson(json, Map.class);
          String model = String.valueOf(parsed.get("model"));
          requests.put(model, json);
          if (model.equals("model-a")) {
            enteredA.countDown();
            try {
              if (!releaseA.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("timeout");
            } catch (InterruptedException e) {
              Thread.currentThread().interrupt();
              throw new IllegalStateException(e);
            }
          }
          var response =
              Map.of(
                  "id",
                  "r-" + model,
                  "created_at",
                  1,
                  "model",
                  model,
                  "output",
                  List.of(),
                  "status",
                  "completed");
          byte[] body =
              ("data: "
                      + JsonUtils.toJson(Map.of("type", "response.completed", "response", response))
                      + "\n\ndata: [DONE]\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var props = new AgentModelProperties();
      var settings = mock(ModelVersions.class);
      String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
      var ca =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("va")
              .ownerId("owner")
              .modelName("model-a")
              .baseUrl(endpoint)
              .enabled(true)
              .credential("cipher-a")
              .build();
      var cb =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("vb")
              .ownerId("owner")
              .modelName("model-b")
              .baseUrl(endpoint)
              .enabled(true)
              .credential("cipher-b")
              .build();
      when(settings.pinned("owner", "va")).thenReturn(Optional.of(ca));
      when(settings.pinned("owner", "vb")).thenReturn(Optional.of(cb));
      when(settings.key(ca)).thenReturn("synthetic-a");
      when(settings.key(cb)).thenReturn("synthetic-b");
      var factory = new AgentModelFactory(settings, owner -> java.util.Optional.empty());
      var options = new ModelExecutionOptions(null, 16000, 180);
      var a =
          currentBinding()
              .ownerId("owner")
              .requestId("ra")
              .model(new ModelView("a", "A", "va", true, "responses"))
              .options(options)
              .remaining(new ExecutionBudgetRemaining(600000, 100))
              .dispatchAllowed(true)
              .build();
      var b =
          currentBinding()
              .ownerId("owner")
              .requestId("rb")
              .model(new ModelView("b", "B", "vb", true, "responses"))
              .options(options)
              .remaining(new ExecutionBudgetRemaining(600000, 100))
              .dispatchAllowed(true)
              .build();
      var selections = mock(TaskModelSelections.class);
      when(selections.beginRequest(any(), anyString(), eq(true))).thenReturn(a, b);
      var lease = RunLease.builder().ownerId("owner").build();
      when(selections.allowsPrivateContext(eq(lease), eq(a), eq("reasoning"), eq("cipher-a")))
          .thenReturn(true);
      when(selections.allowsPrivateContext(eq(lease), eq(a), eq("response"), eq("old-a")))
          .thenReturn(true);
      var model = new SelectedTaskModel(selections, factory, lease);
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var tool =
          ToolUseBlock.builder().id("call-1").name("read").input(Map.of("id", "doc-1")).build();
      var result =
          ToolResultBlock.builder()
              .id("call-1")
              .name("read")
              .output(TextBlock.builder().text("result-value").build())
              .build();
      var reasoning =
          ThinkingBlock.builder()
              .metadata(Map.of("openai.reasoning.encrypted_content", "cipher-a"))
              .build();
      var history =
          List.of(
              Msg.builder().role(MsgRole.ASSISTANT).content(reasoning, tool).build(),
              Msg.builder().role(MsgRole.TOOL).content(result).build(),
              Msg.builder()
                  .role(MsgRole.USER)
                  .content(new ImageBlock(new URLSource("https://example.test/image.png")))
                  .build());
      var first =
          model.stream(
                  history,
                  List.of(),
                  GenerateOptions.builder()
                      .additionalBodyParam("previous_response_id", "old-a")
                      .build())
              .subscribeOn(Schedulers.boundedElastic())
              .collectList()
              .toFuture();
      assertThat(enteredA.await(10, TimeUnit.SECONDS)).isTrue();
      model.stream(
              history,
              List.of(),
              GenerateOptions.builder()
                  .reasoningEffort("low")
                  .additionalBodyParam("previous_response_id", "old-a")
                  .build())
          .collectList()
          .block(Duration.ofSeconds(10));
      releaseA.countDown();
      first.get(10, TimeUnit.SECONDS);
      assertThat(requests.keySet()).containsExactlyInAnyOrder("model-a", "model-b");
      assertThat(requests.get("model-a"))
          .contains(
              "cipher-a",
              "old-a",
              "call-1",
              "doc-1",
              "result-value",
              "https://example.test/image.png");
      assertThat(requests.get("model-b"))
          .contains("call-1", "doc-1", "result-value", "https://example.test/image.png")
          .doesNotContain("old-a", "cipher-a", "\"reasoning\"");
    } finally {
      releaseA.countDown();
      server.stop(0);
      executor.shutdownNow();
    }
  }

  @Test
  void officialResponsesReceivesRecoverableOldResultAndPairedCalls() throws Exception {
    var captured = new java.util.concurrent.atomic.AtomicReference<String>();
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          captured.set(
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          var response =
              Map.of(
                  "id",
                  "response-test",
                  "created_at",
                  1,
                  "model",
                  "model-test",
                  "output",
                  List.of(),
                  "status",
                  "completed");
          byte[] body =
              ("data: "
                      + JsonUtils.toJson(Map.of("type", "response.completed", "response", response))
                      + "\n\ndata: [DONE]\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var props = new AgentModelProperties();
      var settings = mock(ModelVersions.class);
      var config =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("version")
              .ownerId("owner")
              .modelName("model-test")
              .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
              .enabled(true)
              .credential("cipher")
              .build();
      when(settings.pinned("owner", "version")).thenReturn(Optional.of(config));
      when(settings.key(config)).thenReturn("synthetic");
      var selections = mock(TaskModelSelections.class);
      var binding =
          currentBinding()
              .ownerId("owner")
              .requestId("request")
              .model(new ModelView("model", "Model", "version", true, "responses"))
              .options(new ModelExecutionOptions(null, 16000, 180))
              .remaining(new ExecutionBudgetRemaining(600000, 100))
              .dispatchAllowed(true)
              .build();
      when(selections.beginRequest(any(), anyString(), eq(false))).thenReturn(binding);
      var results = mock(com.donts.backend.agent.application.material.ExecutionResults.class);
      when(results.store(any(), eq("call-0"), anyString()))
          .thenReturn("123e4567-e89b-12d3-a456-426614174000");
      var projection =
          new com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection(results);
      var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
      var model =
          new SelectedTaskModel(
              selections,
              new AgentModelFactory(settings, owner -> java.util.Optional.empty()),
              lease,
              projection,
              true);
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var messages = new ArrayList<Msg>();
      for (int i = 0; i < 5; i++) {
        String id = "call-" + i;
        messages.add(
            Msg.builder()
                .role(MsgRole.ASSISTANT)
                .content(
                    ToolUseBlock.builder()
                        .id(id)
                        .name("search_knowledge")
                        .input(Map.of("id", "doc-" + i))
                        .build())
                .build());
        messages.add(
            Msg.builder()
                .role(MsgRole.TOOL)
                .content(
                    ToolResultBlock.builder()
                        .id(id)
                        .name("search_knowledge")
                        .state(ToolResultState.SUCCESS)
                        .output(
                            TextBlock.builder().text("document-" + i + "x".repeat(9000)).build())
                        .build())
                .build());
      }
      var reader =
          io.agentscope.core.model.ToolSchema.builder()
              .name("read_execution_result")
              .description("read")
              .build();
      model.stream(messages, List.of(reader), GenerateOptions.builder().build())
          .collectList()
          .block(Duration.ofSeconds(10));
      String payload = captured.get();
      assertThat(payload.getBytes(StandardCharsets.UTF_8).length).isBetween(36000, 42000);
      assertThat(payload).contains("execution_result_ref", "123e4567-e89b-12d3-a456-426614174000");
      Map<?, ?> request = JsonUtils.fromJson(payload, Map.class);
      var input = (List<?>) request.get("input");
      for (int i = 0; i < 5; i++) {
        String id = "call-" + i;
        assertThat(
                input.stream()
                    .filter(
                        item ->
                            item instanceof Map<?, ?> entry
                                && id.equals(entry.get("call_id"))
                                && "function_call".equals(entry.get("type")))
                    .count())
            .isEqualTo(1);
        assertThat(
                input.stream()
                    .filter(
                        item ->
                            item instanceof Map<?, ?> entry
                                && id.equals(entry.get("call_id"))
                                && "function_call_output".equals(entry.get("type")))
                    .count())
            .isEqualTo(1);
        assertThat(payload).contains("doc-" + i);
      }
      assertThat(payload).contains("\\\"preview\\\":");
      assertThat(payload).doesNotContain("document-0" + "x".repeat(200));
      for (int i = 1; i < 5; i++) assertThat(payload).contains("document-" + i + "x".repeat(200));
      verify(results).store(eq(lease), eq("call-0"), startsWith("document-0"));
    } finally {
      server.stop(0);
    }
  }

  @Test
  void officialProviderContextErrorBecomesScopeRequired() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          byte[] body =
              "{\"error\":{\"message\":\"too large\",\"type\":\"invalid_request_error\",\"code\":\"context_length_exceeded\",\"param\":null}}"
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "application/json");
          exchange.sendResponseHeaders(400, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var props = new AgentModelProperties();
      var settings = mock(ModelVersions.class);
      var config =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("version")
              .ownerId("owner")
              .modelName("custom-unknown-model")
              .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
              .enabled(true)
              .credential("cipher")
              .build();
      when(settings.pinned("owner", "version")).thenReturn(Optional.of(config));
      when(settings.key(config)).thenReturn("synthetic");
      var selections = mock(TaskModelSelections.class);
      var binding =
          currentBinding()
              .ownerId("owner")
              .requestId("request")
              .model(new ModelView("model", "Model", "version", true, "responses"))
              .options(new ModelExecutionOptions(null, 16000, 180))
              .remaining(new ExecutionBudgetRemaining(600000, 100))
              .dispatchAllowed(true)
              .build();
      when(selections.beginRequest(any(), anyString(), eq(false))).thenReturn(binding);
      var model =
          new SelectedTaskModel(
              selections,
              new AgentModelFactory(settings, owner -> java.util.Optional.empty()),
              RunLease.builder().ownerId("owner").build());
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var msg =
          Msg.builder()
              .role(MsgRole.USER)
              .content(TextBlock.builder().text("hello").build())
              .build();
      assertThatThrownBy(
              () ->
                  model.stream(List.of(msg), List.of(), GenerateOptions.builder().build())
                      .collectList()
                      .block(Duration.ofSeconds(10)))
          .isInstanceOfSatisfying(
              com.donts.backend.common.error.BusinessException.class,
              error ->
                  assertThat(error.getCode())
                      .isEqualTo(com.donts.backend.common.error.ErrorCode.AGENT_SCOPE_REQUIRED));
    } finally {
      server.stop(0);
    }
  }

  @Test
  void streamingReasoningDeltasOnlyPersistCompletePrivateItemsOnce() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          StringBuilder events = new StringBuilder();
          for (String text : List.of("one", "two", "three")) {
            events
                .append("data: ")
                .append(
                    JsonUtils.toJson(
                        Map.of(
                            "type",
                            "response.reasoning_summary_text.delta",
                            "delta",
                            text,
                            "item_id",
                            "rs_1",
                            "output_index",
                            0,
                            "summary_index",
                            0)))
                .append("\n\n");
          }
          var reasoning =
              Map.of(
                  "id",
                  "rs_1",
                  "type",
                  "reasoning",
                  "summary",
                  List.of(),
                  "encrypted_content",
                  "opaque-final");
          var response =
              Map.of(
                  "id",
                  "response-a",
                  "created_at",
                  1,
                  "model",
                  "model-a",
                  "output",
                  List.of(reasoning),
                  "status",
                  "completed");
          events
              .append("data: ")
              .append(JsonUtils.toJson(Map.of("type", "response.completed", "response", response)))
              .append("\n\ndata: [DONE]\n\n");
          byte[] body = events.toString().getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var props = new AgentModelProperties();
      var settings = mock(ModelVersions.class);
      var config =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("va")
              .ownerId("owner")
              .modelName("model-a")
              .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
              .enabled(true)
              .credential("cipher")
              .build();
      when(settings.pinned("owner", "va")).thenReturn(Optional.of(config));
      when(settings.key(config)).thenReturn("synthetic");
      var selections = mock(TaskModelSelections.class);
      var lease = RunLease.builder().ownerId("owner").build();
      var binding =
          currentBinding()
              .ownerId("owner")
              .requestId("req")
              .model(new ModelView("a", "A", "va", true, "responses"))
              .options(ModelExecutionOptions.defaults())
              .dispatchAllowed(true)
              .build();
      when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
      var model =
          new SelectedTaskModel(
              selections,
              new AgentModelFactory(settings, owner -> java.util.Optional.empty()),
              lease);
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var message = Msg.builder().role(MsgRole.USER).textContent("hello").build();
      model.stream(List.of(message), List.of(), GenerateOptions.builder().build())
          .collectList()
          .block(Duration.ofSeconds(10));
      verify(selections, times(1)).rememberPrivateContext(lease, binding, "response", "response-a");
      verify(selections, times(1))
          .rememberPrivateContext(lease, binding, "reasoning", "opaque-final");
      verify(selections, times(2))
          .rememberPrivateContext(eq(lease), eq(binding), anyString(), any());
    } finally {
      server.stop(0);
    }
  }

  @Test
  void sameProviderSummaryOnlyReasoningDoesNotBlockNextToolRequest() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    var requests = new AtomicInteger();
    var posted = new AtomicReference<String>();
    server.createContext(
        "/responses",
        exchange -> {
          requests.incrementAndGet();
          posted.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          var response =
              Map.of(
                  "id",
                  "r",
                  "created_at",
                  1,
                  "model",
                  "fixture",
                  "output",
                  List.of(),
                  "status",
                  "completed");
          byte[] body =
              ("data: "
                      + JsonUtils.toJson(Map.of("type", "response.completed", "response", response))
                      + "\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var props = new AgentModelProperties();
      var settings = mock(ModelVersions.class);
      var config =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("v")
              .ownerId("owner")
              .modelName("fixture")
              .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
              .enabled(true)
              .credential("synthetic")
              .build();
      when(settings.pinned("owner", "v")).thenReturn(Optional.of(config));
      when(settings.key(config)).thenReturn("synthetic");
      var binding =
          currentBinding()
              .ownerId("owner")
              .requestId("r")
              .model(new ModelView("m", "M", "v", true, "responses"))
              .options(ModelExecutionOptions.defaults())
              .contextSource("source")
              .dispatchAllowed(true)
              .build();
      var selections = mock(TaskModelSelections.class);
      when(selections.beginRequest(any(), anyString(), anyBoolean())).thenReturn(binding);
      var model =
          new SelectedTaskModel(
              selections,
              new AgentModelFactory(settings, owner -> java.util.Optional.empty()),
              RunLease.builder().ownerId("owner").build());
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var thought =
          ThinkingBlock.builder()
              .thinking("private summary")
              .metadata(Map.of("dontskb.private_source", "source"))
              .build();
      var call = ToolUseBlock.builder().id("call-1").name("read").input(Map.of()).build();
      var result =
          ToolResultBlock.builder()
              .id("call-1")
              .name("read")
              .output(TextBlock.builder().text("real-result").build())
              .build();
      var history =
          List.of(
              Msg.builder().role(MsgRole.ASSISTANT).content(thought, call).build(),
              Msg.builder().role(MsgRole.TOOL).content(result).build());
      model.stream(history, List.of(), null).collectList().block(Duration.ofSeconds(5));
      assertThat(requests).hasValue(1);
      assertThat(posted.get())
          .contains("function_call", "function_call_output", "real-result")
          .doesNotContain("private summary");
      assertThat(history.getFirst().getContent()).contains(thought);
    } finally {
      server.stop(0);
    }
  }

  @Test
  void approvedDocumentReceiptReachesOfficialResponsesWithOriginalCallId() throws Exception {
    var request = new AtomicReference<Map>();
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          request.set(
              JsonUtils.fromJson(
                  new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  Map.class));
          var response =
              Map.of(
                  "id",
                  "r",
                  "created_at",
                  1,
                  "model",
                  "model-a",
                  "output",
                  List.of(),
                  "status",
                  "completed");
          byte[] body =
              ("data: "
                      + JsonUtils.toJson(Map.of("type", "response.completed", "response", response))
                      + "\n\ndata: [DONE]\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var call =
          ToolUseBlock.builder()
              .id("call-receipt")
              .name("apply_document_candidate")
              .input(Map.of("candidateRef", "ref"))
              .content("{}")
              .state(ToolCallState.SUBMITTED)
              .build();
      var state =
          io.agentscope.core.state.AgentState.builder()
              .userId("owner")
              .sessionId("run")
              .context(List.of(new io.agentscope.core.message.AssistantMessage("DontsKb", call)))
              .build();
      var stateStore = new io.agentscope.core.state.InMemoryAgentStateStore();
      stateStore.save("owner", "run", "agent_state", state);
      var lease = RunLease.builder().ownerId("owner").runId("run").goalRevision(1).build();
      var receipt =
          com.donts.backend.agent.application.approval.dto.OperationReceipt.builder()
              .action("document_create")
              .targetId("document-real-INJECTION_MARKER")
              .operationId("operation-real")
              .revision(7)
              .resultHash("hash-real")
              .changedBlockIds(List.of())
              .build();
      var approvals = mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class);
      when(approvals.resolutions(lease))
          .thenReturn(
              List.of(
                  new com.donts.backend.agent.application.approval.dto.ProposalResolution(
                      "call-receipt", 1, "applied", receipt)));
      var returned =
          new com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption(approvals)
              .input(lease, stateStore, List.of(), java.util.Map.of());
      var settings = mock(ModelVersions.class);
      var config =
          ModelConfiguration.builder()
              .apiStyle("responses")
              .id("v")
              .ownerId("owner")
              .modelName("model-a")
              .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
              .enabled(true)
              .credential("cipher")
              .build();
      when(settings.pinned("owner", "v")).thenReturn(Optional.of(config));
      when(settings.key(config)).thenReturn("synthetic");
      var factory = new AgentModelFactory(settings, owner -> java.util.Optional.empty());
      var selections = mock(TaskModelSelections.class);
      var binding =
          currentBinding()
              .ownerId("owner")
              .requestId("r")
              .model(new ModelView("a", "A", "v", true, "responses"))
              .options(ModelExecutionOptions.defaults())
              .dispatchAllowed(true)
              .build();
      when(selections.beginRequest(any(), anyString(), eq(false))).thenReturn(binding);
      var model = new SelectedTaskModel(selections, factory, lease);
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var assistant = Msg.builder().role(MsgRole.ASSISTANT).content(call).build();
      model.stream(
              List.of(assistant, returned.getFirst()), List.of(), GenerateOptions.builder().build())
          .collectList()
          .block(Duration.ofSeconds(10));
      var input = (List<Map>) request.get().get("input");
      var result =
          input.stream()
              .filter(item -> "function_call_output".equals(item.get("type")))
              .findFirst()
              .orElseThrow();
      assertThat(result).containsEntry("call_id", "call-receipt");
      assertThat(String.valueOf(result.get("output")))
          .contains("document-real-INJECTION_MARKER", "operation-real", "hash-real", "7");
      var payload =
          com.donts.backend.common.json.JsonUtils.fromJson(
              String.valueOf(result.get("output")), Map.class);
      assertThat(payload).containsEntry("status", "applied");
      assertThat(payload).containsKey("receipt");
    } finally {
      server.stop(0);
    }
  }

  private static ModelRequestBinding.ModelRequestBindingBuilder currentBinding() {
    return ModelRequestBinding.builder()
        .options(
            new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(
                null, 16384, 180))
        .remaining(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 100));
  }
}
