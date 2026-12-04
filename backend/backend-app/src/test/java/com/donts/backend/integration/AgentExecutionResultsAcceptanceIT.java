package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=true"})
class AgentExecutionResultsAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired IdentityApi identity;
  @Autowired ExecutionResults results;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    }
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
    String endpoint = required("TEST_ASSET_ENDPOINT");
    if (!endpoint.matches("http://127[.]0[.]0[.]1:[0-9]+")) {
      throw new IllegalStateException("Explicit isolated TEST_ASSET_ENDPOINT required");
    }
    registry.add("backend.asset.endpoint", () -> endpoint);
    registry.add("backend.asset.access-key", () -> required("TEST_ASSET_ACCESS_KEY"));
    registry.add("backend.asset.secret-key", () -> required("TEST_ASSET_SECRET_KEY"));
    registry.add("backend.asset.region", () -> "us-east-1");
    registry.add("backend.asset.bucket", () -> "agent-test");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> java.util.Base64.getEncoder().encodeToString(new byte[32]));
  }

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) {
      throw new IllegalStateException("Missing " + name);
    }
    return value;
  }

  @Test
  void inlineAndS3ResultsRoundTripExactBytesAndRemainFenced() throws Exception {
    String owner =
        identity
            .initialize(
                "result-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-result-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String digest =
        HexFormat.of()
            .formatHex(
                java.security.MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
    var session = new SessionReference(owner, digest);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("results")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    String small = "甲🙂\n".repeat(2000);
    String large = "结果🙂\n".repeat(14000);
    String inlineRef = results.store(lease, "small-call", small);
    String remoteRef = results.store(lease, "large-call", large);
    assertThat(results.store(lease, "large-call", large)).isEqualTo(remoteRef);
    assertThatThrownBy(() -> results.store(lease, "large-call", large + "changed"))
        .isInstanceOf(RuntimeException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT inline_bytes IS NOT NULL FROM agent_execution_results WHERE ref=?",
                Boolean.class,
                inlineRef))
        .isTrue();
    assertThat(
            jdbc.queryForObject(
                "SELECT temporary_id IS NOT NULL FROM agent_execution_results WHERE ref=?",
                Boolean.class,
                remoteRef))
        .isTrue();
    assertThat(readAll(lease, inlineRef).getBytes(StandardCharsets.UTF_8))
        .isEqualTo(small.getBytes(StandardCharsets.UTF_8));
    assertThat(readAll(lease, remoteRef).getBytes(StandardCharsets.UTF_8))
        .isEqualTo(large.getBytes(StandardCharsets.UTF_8));
    jdbc.update("UPDATE agent_execution_results SET chunk_hashes=NULL WHERE ref=?", remoteRef);
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var start = new java.util.concurrent.CountDownLatch(1);
      var first =
          executor.submit(
              () -> {
                start.await();
                return results.read(lease, remoteRef, 0, 100);
              });
      var second =
          executor.submit(
              () -> {
                start.await();
                return results.read(lease, remoteRef, 99, 100);
              });
      start.countDown();
      assertThat(first.get(10, java.util.concurrent.TimeUnit.SECONDS).content()).isNotEmpty();
      assertThat(second.get(10, java.util.concurrent.TimeUnit.SECONDS).content()).isNotEmpty();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT chunk_hashes IS NOT NULL FROM agent_execution_results WHERE ref=?",
                Boolean.class,
                remoteRef))
        .isTrue();
    assertThat(readAll(lease, remoteRef).getBytes(StandardCharsets.UTF_8))
        .isEqualTo(large.getBytes(StandardCharsets.UTF_8));
    assertThatThrownBy(
            () ->
                results.read(
                    lease.toBuilder().goalRevision(lease.goalRevision() + 1).build(),
                    remoteRef,
                    0,
                    1024))
        .isInstanceOf(RuntimeException.class);
    jdbc.update(
        "UPDATE agent_execution_results SET expires_at=now()-interval '1 second' WHERE ref=?",
        inlineRef);
    assertThatThrownBy(() -> results.read(lease, inlineRef, 0, 1024))
        .isInstanceOf(RuntimeException.class);
    realSdkProjectionAndReaderRecoverPersistedBytes(lease);
    tasks.cancel(owner, task.id());
    assertThatThrownBy(() -> results.read(lease, remoteRef, 0, 1024))
        .isInstanceOf(RuntimeException.class);
  }

  private void realSdkProjectionAndReaderRecoverPersistedBytes(RunLease lease) throws Exception {
    var captured = new java.util.concurrent.atomic.AtomicReference<String>();
    var server =
        com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          captured.set(
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
          var response =
              Map.of(
                  "id",
                  "r",
                  "created_at",
                  1,
                  "model",
                  "test",
                  "output",
                  List.of(),
                  "status",
                  "completed");
          byte[] body =
              ("data: "
                      + com.donts.backend.common.json.JsonUtils.toJson(
                          Map.of("type", "response.completed", "response", response))
                      + "\n\ndata: [DONE]\n\n")
                  .getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    server.start();
    try {
      var properties =
          new com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties();
      var settings =
          org.mockito.Mockito.mock(com.donts.backend.agent.application.model.ModelVersions.class);
      var config =
          com.donts.backend.agent.application.model.dto.ModelConfiguration.builder()
              .id("version")
              .ownerId(lease.ownerId())
              .modelName("test")
              .apiStyle("responses")
              .baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
              .enabled(true)
              .credential("cipher")
              .build();
      org.mockito.Mockito.when(settings.pinned(lease.ownerId(), "version"))
          .thenReturn(Optional.of(config));
      org.mockito.Mockito.when(settings.key(config)).thenReturn("synthetic");
      var selections =
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.model.TaskModelSelections.class);
      var binding =
          com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
              .ownerId(lease.ownerId())
              .requestId("request")
              .model(new ModelView("model", "Model", "version", true, "responses"))
              .options(
                  new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(
                      null, 16000, 180))
              .remaining(
                  new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                      600000, 100))
              .dispatchAllowed(true)
              .build();
      org.mockito.Mockito.when(
              selections.beginRequest(
                  org.mockito.ArgumentMatchers.any(),
                  org.mockito.ArgumentMatchers.anyString(),
                  org.mockito.ArgumentMatchers.eq(false)))
          .thenReturn(binding);
      var projection =
          new com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection(results);
      var model =
          new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
              selections,
              new com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory(settings),
              lease,
              projection,
              true);
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      String original = "原文🙂".repeat(12000);
      var messages = new ArrayList<io.agentscope.core.message.Msg>();
      for (int i = 0; i < 5; i++) {
        String id = "persisted-" + i;
        messages.add(
            io.agentscope.core.message.Msg.builder()
                .role(io.agentscope.core.message.MsgRole.ASSISTANT)
                .content(
                    io.agentscope.core.message.ToolUseBlock.builder()
                        .id(id)
                        .name("search_knowledge")
                        .input(Map.of("q", "test"))
                        .build())
                .build());
        messages.add(
            io.agentscope.core.message.Msg.builder()
                .role(io.agentscope.core.message.MsgRole.TOOL)
                .content(
                    io.agentscope.core.message.ToolResultBlock.builder()
                        .id(id)
                        .name("search_knowledge")
                        .state(io.agentscope.core.message.ToolResultState.SUCCESS)
                        .output(
                            io.agentscope.core.message.TextBlock.builder().text(original).build())
                        .build())
                .build());
      }
      var reader =
          io.agentscope.core.model.ToolSchema.builder()
              .name("read_execution_result")
              .description("read")
              .build();
      model.stream(
              messages, List.of(reader), io.agentscope.core.model.GenerateOptions.builder().build())
          .collectList()
          .block(java.time.Duration.ofSeconds(10));
      Map<?, ?> request =
          com.donts.backend.common.json.JsonUtils.fromJson(captured.get(), Map.class);
      var inputs = (List<?>) request.get("input");
      var output =
          inputs.stream()
              .filter(
                  item ->
                      item instanceof Map<?, ?> entry
                          && "persisted-0".equals(entry.get("call_id"))
                          && "function_call_output".equals(entry.get("type")))
              .map(item -> (Map<?, ?>) item)
              .findFirst()
              .orElseThrow();
      var summary =
          com.donts.backend.common.json.JsonUtils.fromJson(
              String.valueOf(output.get("output")), Map.class);
      String ref = String.valueOf(summary.get("resultRef"));
      var toolkit =
          new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
                  results, reactor.core.scheduler.Schedulers.immediate())
              .toolkit(lease);
      StringBuilder restored = new StringBuilder();
      int offset = 0;
      while (true) {
        var input = Map.<String, Object>of("resultRef", ref, "offset", offset, "limitBytes", 16384);
        var use =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("reader")
                .name("read_execution_result")
                .input(input)
                .build();
        var result =
            toolkit
                .getTool("read_execution_result")
                .callAsync(
                    io.agentscope.core.tool.ToolCallParam.builder()
                        .toolUseBlock(use)
                        .input(input)
                        .build())
                .block();
        var page =
            com.donts.backend.common.json.JsonUtils.fromJson(
                ((io.agentscope.core.message.TextBlock) result.getOutput().getFirst()).getText(),
                Map.class);
        restored.append(page.get("content"));
        if (Boolean.TRUE.equals(page.get("complete"))) break;
        offset = ((Number) page.get("nextOffset")).intValue();
      }
      assertThat(restored.toString().getBytes(StandardCharsets.UTF_8))
          .isEqualTo(original.getBytes(StandardCharsets.UTF_8));
      for (int i = 0; i < 5; i++) {
        String id = "persisted-" + i;
        assertThat(
                inputs.stream()
                    .filter(
                        item -> item instanceof Map<?, ?> entry && id.equals(entry.get("call_id")))
                    .count())
            .isEqualTo(2);
      }
    } finally {
      server.stop(0);
    }
  }

  private String readAll(RunLease lease, String ref) {
    StringBuilder all = new StringBuilder();
    int offset = 0;
    while (true) {
      var page = results.read(lease, ref, offset, 16384);
      all.append(page.content());
      if (page.complete()) {
        return all.toString();
      }
      assertThat(page.nextOffset()).isGreaterThan(offset);
      offset = page.nextOffset();
    }
  }
}
