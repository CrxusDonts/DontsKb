package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;

import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.CopyOnWriteArrayList;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

/** 本次专用中间件和真实 JAR；模型仅是回环协议夹具。 */
@Testcontainers
class UnifiedAgentIT extends BackendTestSupport {
  static HttpServer model;
  static final List<JsonNode> requests = new CopyOnWriteArrayList<>();
  static volatile CountDownLatch streamingGate = new CountDownLatch(0);

  private static final java.util.regex.Pattern CANDIDATE_REF_PATTERN =
      java.util.regex.Pattern.compile("\"candidateRef\"\\s*:\\s*\"([^\"]+)\"");

  @BeforeAll
  static void configureUnifiedAgent() throws Exception {
    model = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    model.createContext(
        "/v1/responses",
        exchange -> {
          JsonNode payload = JSON.readTree(exchange.getRequestBody().readAllBytes());
          String serialized = payload.toString();
          if (serialized.contains("收集箱的后台理解助手")) {
            var enrichStream = new StringBuilder();
            String enrichJson = "{\"summary\":\"已确认收集\",\"imageCaption\":null,\"tags\":[]}";
            enrichStream.append(
                sseEvent(
                    "response.output_text.delta",
                    Map.of(
                        "delta",
                        enrichJson,
                        "item_id",
                        "msg-enrich",
                        "output_index",
                        0,
                        "content_index",
                        0)));
            enrichStream.append(
                completedResponse(
                    List.of(
                        Map.of(
                            "id",
                            "msg-enrich",
                            "type",
                            "message",
                            "role",
                            "assistant",
                            "status",
                            "completed",
                            "content",
                            List.of(
                                Map.of(
                                    "type",
                                    "output_text",
                                    "text",
                                    enrichJson,
                                    "annotations",
                                    List.of()))))));
            enrichStream.append("data: [DONE]\n\n");
            byte[] enrichBody = enrichStream.toString().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
            exchange.sendResponseHeaders(200, enrichBody.length);
            try (var output = exchange.getResponseBody()) {
              output.write(enrichBody);
            }
            return;
          }
          requests.add(payload);
          boolean thinking = serialized.contains("流式思考验收");
          boolean overflow = serialized.contains("思考字节超限");
          boolean create = serialized.contains("统一新建页面");
          boolean capture = serialized.contains("统一收集审批恢复");
          int toolResults = 0;
          String candidateRef = null;
          for (JsonNode item : payload.path("input")) {
            if ("function_call_output".equals(item.path("type").asString())) {
              toolResults++;
              var matcher = CANDIDATE_REF_PATTERN.matcher(item.path("output").asString());
              if (matcher.find()) {
                candidateRef = matcher.group(1);
              }
            }
          }
          var stream = new StringBuilder();
          boolean schedule =
              serialized.contains("安排离线验收")
                  && payload
                      .path("tools")
                      .valueStream()
                      .anyMatch(tool -> "manage_schedule".equals(tool.path("name").asString()));
          if (schedule && toolResults == 0) {
            appendFunctionCall(
                stream,
                "fc-schedule",
                "schedule-call",
                "manage_schedule",
                JSON.writeValueAsString(
                    Map.of(
                        "action",
                        "create",
                        "type",
                        "once",
                        "instruction",
                        "检查离线验收结果",
                        "runAt",
                        java.time.Instant.now().plusSeconds(4).toString(),
                        "timeZone",
                        "Asia/Shanghai")));
            stream.append(completedResponse(List.of()));
          } else if (capture && toolResults == 0) {
            appendFunctionCall(
                stream,
                "fc-capture",
                "capture-call",
                "create_capture_note",
                "{\"title\":\"待确认的收集\",\"text\":\"确认后才生效\"}");
            stream.append(completedResponse(List.of()));
          } else if (create && toolResults == 0) {
            appendFunctionCall(
                stream,
                "fc-prepare",
                "prepare-create-call",
                "prepare_document_create",
                "{\"title\":\"提案新页面\",\"format\":\"markdown\",\"body\":\"第一段 **加粗格式**\\n\\n第二段\"}");
            stream.append(completedResponse(List.of()));
          } else if (create && toolResults == 1 && candidateRef != null) {
            appendFunctionCall(
                stream,
                "fc-apply",
                "apply-create-call",
                "apply_document_candidate",
                "{\"candidateRef\":\"" + candidateRef + "\"}");
            stream.append(completedResponse(List.of()));
          } else {
            if (thinking) {
              try {
                if (!streamingGate.await(60, TimeUnit.SECONDS))
                  throw new IOException("SSE observer not ready");
              } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new IOException(error);
              }
              List<String> thoughts =
                  overflow
                      ? List.of("思".repeat(21845) + "a", "💡", "x")
                      : List.of("先分析问题", "再核对材料");
              for (String thought : thoughts) {
                stream.append(
                    sseEvent(
                        "response.reasoning_summary_text.delta",
                        Map.of(
                            "delta",
                            thought,
                            "item_id",
                            "rs-unified",
                            "output_index",
                            0,
                            "summary_index",
                            0)));
              }
            }
            String answer =
                serialized.contains("只供测试的博客正文")
                    ? "{\"title\":\"测试标题\",\"summary\":\"测试摘要\",\"slug\":\"demo-post\",\"tags\":[\"测试\"]}"
                    : "直接完成的回答";
            stream.append(
                sseEvent(
                    "response.output_text.delta",
                    Map.of(
                        "delta",
                        answer,
                        "item_id",
                        "msg-unified",
                        "output_index",
                        1,
                        "content_index",
                        0)));
            Map<String, Object> message =
                Map.of(
                    "id",
                    "msg-unified",
                    "type",
                    "message",
                    "role",
                    "assistant",
                    "status",
                    "completed",
                    "content",
                    List.of(
                        Map.of("type", "output_text", "text", answer, "annotations", List.of())));
            stream.append(completedResponse(List.of(message)));
          }
          stream.append("data: [DONE]\n\n");
          byte[] body = stream.toString().getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          try (var output = exchange.getResponseBody()) {
            output.write(body);
          }
        });
    model.start();
    // 基类已初始化测试账号并启动本次隔离进程；仅重启该进程以启用合成模型。
    stop();
    Path log = Path.of("target", "unified-agent-http.log");
    application =
        process(
                "--server.port=0",
                "--server.address=127.0.0.1",
                "--backend.agent.enabled=true",
                "--backend.agent.worker-enabled=true",
                "--backend.agent.allow-loopback-http=true",
                "--backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
            .redirectOutput(log.toFile())
            .start();
    awaitReadiness(log);
    configurePersonalModel(login("alice"));
    configurePersonalModel(login("bob"));
  }

  private static void configurePersonalModel(String token) throws Exception {
    JsonNode provider =
        responseData(
            request(
                "POST",
                "/api/v1/agent/model-providers",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID().toString(),
                    "baseRevision",
                    0,
                    "name",
                    "测试服务商",
                    "apiStyle",
                    "responses",
                    "baseUrl",
                    "http://127.0.0.1:" + model.getAddress().getPort() + "/v1",
                    "apiKey",
                    "isolated-synthetic-only",
                    "useProxy",
                    false)));
    JsonNode profile =
        responseData(
            request(
                "POST",
                "/api/v1/agent/model-profiles",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID().toString(),
                    "baseRevision",
                    0,
                    "name",
                    "隔离模型",
                    "providerId",
                    provider.get("id").asText(),
                    "modelName",
                    "unified-contract",
                    "enabled",
                    true)));
    long revision =
        responseData(request("GET", "/api/v1/agent/model-profiles", token, null))
            .get("revision")
            .asLong();
    responseData(
        request(
            "PUT",
            "/api/v1/agent/model-profiles/default",
            token,
            Map.of(
                "operationId",
                UUID.randomUUID().toString(),
                "catalogRevision",
                revision,
                "selection",
                Map.of(
                    "source",
                    "personal",
                    "profileId",
                    profile.get("id").asString(),
                    "expectedRevision",
                    profile.get("revision").asLong(),
                    "catalogRevision",
                    revision,
                    "expectedModelVersion",
                    profile.get("configurationVersionId").asString()))));
  }

  private static String sseEvent(String type, Map<String, Object> data) {
    Map<String, Object> event = new LinkedHashMap<>(data);
    event.put("type", type);
    event.put("sequence_number", 1);
    return "event: " + type + "\ndata: " + JSON.writeValueAsString(event) + "\n\n";
  }

  private static String completedResponse(List<Map<String, Object>> output) {
    return sseEvent(
        "response.completed",
        Map.of(
            "response",
            Map.of(
                "id",
                "resp-unified-test",
                "object",
                "response",
                "created_at",
                1,
                "status",
                "completed",
                "model",
                "unified-contract",
                "output",
                output)));
  }

  private static void appendFunctionCall(
      StringBuilder stream, String itemId, String callId, String name, String arguments) {
    stream.append(
        sseEvent(
            "response.output_item.added",
            Map.of(
                "output_index",
                0,
                "item",
                Map.of(
                    "id",
                    itemId,
                    "type",
                    "function_call",
                    "call_id",
                    callId,
                    "name",
                    name,
                    "arguments",
                    ""))));
    stream.append(
        sseEvent(
            "response.function_call_arguments.delta",
            Map.of("output_index", 0, "item_id", itemId, "delta", arguments)));
  }

  @AfterAll
  static void stopModel() {
    if (model != null) model.stop(0);
  }

  @BeforeEach
  void clearRequests() {
    requests.clear();
  }

  @Test
  void publishingMetadataUsesOnlyTheOwnersModelAndReturnsAnUnsavedSuggestion() throws Exception {
    String path = "/api/v1/publishing/metadata-suggestions";
    Map<String, String> input = Map.of("title", "原题", "text", "只供测试的博客正文");
    String token = login("alice");
    int[] counts = publishingAndChatCounts();
    assertThat(request("POST", path, null, input).statusCode()).isEqualTo(401);
    var missing = request("POST", path, login("outsider"), input);
    assertThat(missing.statusCode()).isEqualTo(503);
    assertThat(JSON.readTree(missing.body()).get("code").asString())
        .isEqualTo("agent_model_unavailable");
    for (String invalidText : List.of("  ", "字".repeat(16_001))) {
      var invalid = request("POST", path, token, Map.of("title", "原题", "text", invalidText));
      assertThat(invalid.statusCode()).isEqualTo(400);
    }
    assertThat(requests).isEmpty();
    var success = request("POST", path, token, input);
    assertThat(success.statusCode()).isEqualTo(200);
    assertThat(success.headers().firstValue("Cache-Control")).contains("no-store");
    assertThat(responseData(success))
        .isEqualTo(
            JSON.readTree(
                """
            {"title":"测试标题","summary":"测试摘要","slug":"demo-post","tags":["测试"]}
            """));
    assertThat(requests)
        .singleElement()
        .satisfies(
            payload -> {
              assertThat(payload.path("tools").size()).isZero();
              assertThat(payload.path("model").asString()).isEqualTo("unified-contract");
              assertThat(payload.path("input").toString()).contains("只供测试的博客正文", "原题");
            });
    var badOutput = request("POST", path, token, Map.of("title", "原题", "text", "返回无效格式"));
    assertThat(badOutput.statusCode()).isEqualTo(502);
    assertThat(JSON.readTree(badOutput.body()).get("code").asString())
        .isEqualTo("publishing_suggestion_failed");
    assertThat(badOutput.body()).doesNotContain("直接完成的回答", "返回无效格式");
    assertThat(publishingAndChatCounts()).containsExactly(counts);
  }

  private int[] publishingAndChatCounts() throws Exception {
    try (var connection = database();
        var sql = connection.createStatement();
        var rows =
            sql.executeQuery(
                """
            SELECT (SELECT count(*) FROM publishing_posts), (SELECT count(*) FROM publishing_versions),
                   (SELECT count(*) FROM publishing_previews), (SELECT count(*) FROM agent_conversations)
            """)) {
      rows.next();
      return new int[] {rows.getInt(1), rows.getInt(2), rows.getInt(3), rows.getInt(4)};
    }
  }

  @Test
  void thinkingEventsStreamImmediatelyAndOverflowDoesNotBlockCompletion() throws Exception {
    for (boolean overflow : List.of(false, true)) {
      String token = login("alice");
      String conversation =
          responseData(
                  request(
                      "POST",
                      "/api/v1/agent/conversations",
                      token,
                      Map.of("operationId", UUID.randomUUID().toString())))
              .get("id")
              .asString();
      streamingGate = new CountDownLatch(1);
      String task =
          responseData(
                  request(
                      "POST",
                      "/api/v1/agent/conversations/" + conversation + "/messages",
                      token,
                      Map.of(
                          "operationId",
                          UUID.randomUUID().toString(),
                          "content",
                          "流式思考验收" + (overflow ? "思考字节超限" : "正常"))))
              .get("task")
              .get("id")
              .asString();
      var streamRequest =
          HttpRequest.newBuilder(
                  URI.create(
                      origin + "/api/v1/agent/conversations/" + conversation + "/events?after=0"))
              .header("Authorization", "Bearer " + token)
              .timeout(Duration.ofSeconds(30))
              .GET()
              .build();
      try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
        var response = HTTP.send(streamRequest, HttpResponse.BodyHandlers.ofInputStream());
        assertThat(response.statusCode()).isEqualTo(200);
        try (var reader =
            new BufferedReader(new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
          // Backlog is already being sent while the model is gated; release only after receiving
          // it.
          assertThat(reader.readLine()).startsWith("id:");
          long start = System.nanoTime();
          streamingGate.countDown();
          var reading =
              executor.submit(
                  () -> {
                    var kinds = new ArrayList<String>();
                    String kind = "";
                    String line;
                    while ((line = reader.readLine()) != null) {
                      if (line.startsWith("event:")) kind = line.substring(6);
                      if (line.startsWith("data:")
                          && Set.of("thinking_delta", "message_delta").contains(kind)) {
                        JsonNode event = JSON.readTree(line.substring(5));
                        assertThat(event.get("kind").asString()).isEqualTo(kind);
                        assertThat(event.get("sequence").asLong()).isPositive();
                        assertThat(event.get("payload").get("text").asString()).isNotEmpty();
                        assertThat(event.get("payload").has("task")).isFalse();
                        kinds.add(kind);
                        if (kind.equals("message_delta")) {
                          assertThat(event.get("payload").get("text").asString())
                              .isEqualTo("直接完成的回答");
                          break;
                        }
                      }
                    }
                    return kinds;
                  });
          List<String> observedKinds = reading.get(2, TimeUnit.SECONDS);
          assertThat(observedKinds).hasSizeGreaterThanOrEqualTo(2);
          assertThat(observedKinds.getLast()).isEqualTo("message_delta");
          assertThat(observedKinds.subList(0, observedKinds.size() - 1))
              .containsOnly("thinking_delta");
          double latency = (System.nanoTime() - start) / 1_000_000.0;
          System.out.println(
              "HTTP observer reasoning-to-answer latency (overflow="
                  + overflow
                  + "): "
                  + latency
                  + " ms");
          assertThat(latency).isLessThan(2000);
        }
      } finally {
        streamingGate.countDown();
      }
      await()
          .atMost(Duration.ofSeconds(15))
          .untilAsserted(
              () -> {
                var saved =
                    responseData(
                            request(
                                "GET",
                                "/api/v1/agent/conversations/" + conversation + "/snapshot",
                                token,
                                null))
                        .get("tasks")
                        .get(0);
                assertThat(saved.get("status").asString()).isEqualTo("completed");
                assertThat(saved.get("answer").asString()).isEqualTo("直接完成的回答");
              });
      try (var connection = database();
          var query =
              connection.prepareStatement("SELECT thinking_bytes FROM agent_tasks WHERE id=?")) {
        query.setString(1, task);
        try (var result = query.executeQuery()) {
          assertThat(result.next()).isTrue();
          assertThat(result.getInt(1)).isEqualTo(overflow ? 65537 : 30);
        }
      }
      try (var connection = database();
          var query =
              connection.prepareStatement(
                  "SELECT content FROM agent_stream_messages WHERE task_id=? ORDER BY ordinal DESC LIMIT 1")) {
        query.setString(1, task);
        try (var result = query.executeQuery()) {
          assertThat(result.next()).isTrue();
          assertThat(result.getString(1)).isEqualTo("直接完成的回答");
        }
      }
      try (var connection = database();
          var query =
              connection.prepareStatement(
                  "SELECT kind,payload->>'text' FROM agent_events WHERE task_id=? AND kind IN ('thinking_delta','message_delta') ORDER BY sequence")) {
        query.setString(1, task);
        try (var result = query.executeQuery()) {
          var kinds = new ArrayList<String>();
          var thoughts = new StringBuilder();
          while (result.next()) {
            kinds.add(result.getString(1));
            if (result.getString(1).equals("thinking_delta")) thoughts.append(result.getString(2));
            else assertThat(result.getString(2)).isEqualTo("直接完成的回答");
          }
          assertThat(kinds).hasSizeGreaterThanOrEqualTo(2);
          assertThat(kinds.getLast()).isEqualTo("message_delta");
          assertThat(kinds.subList(0, kinds.size() - 1)).containsOnly("thinking_delta");
          if (overflow) {
            assertThat(thoughts.toString().getBytes(StandardCharsets.UTF_8).length)
                .isPositive()
                .isLessThanOrEqualTo(65536);
            assertThat(thoughts.toString()).startsWith("思").doesNotContain("💡", "x");
          } else {
            assertThat(thoughts.toString()).isEqualTo("先分析问题再核对材料");
          }
        }
      }
    }
  }

  @Test
  void unifiedCaptureWaitsForConfirmationAndResumesFromFormalReceipt() throws Exception {
    String token = login("alice");
    String conversation =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations",
                    token,
                    Map.of("operationId", UUID.randomUUID().toString())))
            .get("id")
            .asString();
    var task =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations/" + conversation + "/messages",
                    token,
                    Map.of("operationId", UUID.randomUUID().toString(), "content", "统一收集审批恢复")))
            .get("task");
    String snapshotPath = "/api/v1/agent/conversations/" + conversation + "/snapshot";
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              var current =
                  responseData(request("GET", snapshotPath, token, null)).get("tasks").get(0);
              assertThat(current.get("id")).isEqualTo(task.get("id"));
              assertThat(current.get("status").asString()).isEqualTo("waiting_confirmation");
              assertThat(current.get("proposals").size()).isEqualTo(1);
            });
    try (var connection = database();
        var sql = connection.createStatement();
        var results = sql.executeQuery("SELECT count(*) FROM captures WHERE title='待确认的收集'")) {
      assertThat(results.next()).isTrue();
      assertThat(results.getInt(1)).isZero();
    }
    var proposal =
        responseData(request("GET", snapshotPath, token, null))
            .get("tasks")
            .get(0)
            .get("proposals")
            .get(0);
    var decision =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "digest",
            proposal.get("digest").asString());
    String confirmPath = "/api/v1/agent/proposals/" + proposal.get("id").asString() + "/confirm";
    var applied = responseData(request("POST", confirmPath, token, decision));
    assertThat(applied.get("status").asString()).isEqualTo("applied");
    assertThat(responseData(request("POST", confirmPath, token, decision)).get("receipt"))
        .isEqualTo(applied.get("receipt"));
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              var current =
                  responseData(request("GET", snapshotPath, token, null)).get("tasks").get(0);
              assertThat(current.get("status").asString()).isEqualTo("completed");
              assertThat(current.get("modelRequests").asInt()).isEqualTo(2);
            });
    try (var connection = database();
        var sql = connection.createStatement();
        var results = sql.executeQuery("SELECT count(*) FROM captures WHERE title='待确认的收集'")) {
      assertThat(results.next()).isTrue();
      assertThat(results.getInt(1)).isEqualTo(1);
    }
    assertThat(requests).hasSize(2);
  }

  @Test
  void scheduledConversationRunsAfterSubmissionWithoutAnOpenClient() throws Exception {
    String token = login("alice");
    String base = "/api/v1/agent/conversations";
    String id =
        responseData(
                request("POST", base, token, Map.of("operationId", UUID.randomUUID().toString())))
            .get("id")
            .asString();
    String path = base + "/" + id;
    var accepted =
        responseData(
            request(
                "POST",
                path + "/messages",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID().toString(),
                    "content",
                    "安排离线验收，稍后检查结果",
                    "executionInputs",
                    Map.of("timeZone", "Asia/Shanghai"))));
    String creator = accepted.get("task").get("id").asString();

    // 提交后客户端完全离线。仅从专用测试库观察真实 worker 和调度轮询的最终结果。
    await()
        .atMost(Duration.ofSeconds(45))
        .untilAsserted(
            () -> {
              try (var connection = database();
                  var query =
                      connection.prepareStatement(
                          """
              SELECT t.status FROM agent_schedule_occurrences o
              JOIN agent_schedules s ON s.id=o.schedule_id
              JOIN agent_tasks t ON t.id=o.task_id AND t.conversation_id=s.conversation_id
              WHERE s.created_by_task_id=?
              """)) {
                query.setString(1, creator);
                try (var rows = query.executeQuery()) {
                  assertThat(rows.next()).isTrue();
                  assertThat(rows.getString(1)).isEqualTo("completed");
                  assertThat(rows.next()).isFalse();
                }
              }
            });
    var schedule = responseData(request("GET", path + "/schedules", token, null)).get(0);
    assertThat(schedule.path("createdByTaskId").asString()).isEqualTo(creator);
    assertThat(schedule.path("status").asString()).isEqualTo("completed");
    var tasks = responseData(request("GET", path + "/snapshot", token, null)).path("tasks");
    assertThat(tasks.valueStream().toList())
        .hasSize(2)
        .anySatisfy(
            task -> {
              assertThat(task.path("goal").asString()).isEqualTo("检查离线验收结果");
              assertThat(task.path("answer").asString()).isEqualTo("直接完成的回答");
            });
    assertThat(requests)
        .anySatisfy(
            payload -> {
              assertThat(payload.path("tools").toString()).contains("manage_schedule");
              assertThat(payload.path("input").toString() + payload.path("instructions").toString())
                  .contains("发起本次任务的设备时区为 Asia/Shanghai");
            });

    // 从已经执行过工具的回答另开，原定时任务和调度执行记录仍只属于来源会话。
    int modelCalls = requests.size();
    var branch =
        responseData(
            request(
                "POST",
                path + "/forks",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID(),
                    "anchor",
                    Map.of("kind", "task_answer", "id", creator, "goalRevision", 1))));
    String branchPath = base + "/" + branch.get("id").asString();
    var branchSnapshot = responseData(request("GET", branchPath + "/snapshot", token, null));
    assertThat(branchSnapshot.path("messages").size()).isGreaterThanOrEqualTo(2);
    assertThat(branchSnapshot.path("tasks").size()).isZero();
    assertThat(responseData(request("GET", branchPath + "/schedules", token, null)).size())
        .isZero();
    assertThat(responseData(request("GET", path + "/schedules", token, null)).size()).isOne();
    assertThat(requests).hasSize(modelCalls);
  }

  @Test
  void forksVisibleTextAtEachAnchorAndContinuesWithoutReplayingSourceWork() throws Exception {
    String token = login("alice");
    String base = "/api/v1/agent/conversations";
    String source =
        responseData(request("POST", base, token, Map.of("operationId", UUID.randomUUID())))
            .get("id")
            .asString();
    String path = base + "/" + source;
    String goal = "分支验收的原始问题";
    var accepted =
        responseData(
            request(
                "POST",
                path + "/messages",
                token,
                Map.of("operationId", UUID.randomUUID(), "content", goal)));
    String task = accepted.get("task").get("id").asString();
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              var current =
                  responseData(request("GET", path + "/snapshot", token, null)).get("tasks").get(0);
              assertThat(current.get("status").asString()).isEqualTo("completed");
            });
    var snapshot = responseData(request("GET", path + "/snapshot", token, null));
    var completed = snapshot.get("tasks").get(0);
    String stream = completed.get("messageHistory").get("items").get(0).get("id").asString();
    String answer = completed.get("answer").asString();
    var later =
        responseData(
            request(
                "POST",
                path + "/messages",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID(),
                    "content",
                    "分支后不应出现",
                    "action",
                    "status_query")));
    String operation = UUID.randomUUID().toString();
    var anchor = Map.of("kind", "task_answer", "id", task, "goalRevision", 1);
    var input = Map.of("operationId", operation, "anchor", anchor);
    var created = request("POST", path + "/forks", token, input);
    assertThat(created.statusCode()).isEqualTo(201);
    JsonNode branch = responseData(created);
    String branchPath = base + "/" + branch.get("id").asString();
    assertThat(branch.get("title").asString()).contains("分支");
    assertThat(responseData(request("POST", path + "/forks", token, input)).get("id"))
        .isEqualTo(branch.get("id"));
    var frozen = responseData(request("GET", branchPath + "/snapshot", token, null));
    assertThat(frozen.get("tasks").size()).isZero();
    assertThat(frozen.get("references").size()).isZero();
    var messages = frozen.get("messages").valueStream().toList();
    assertThat(messages).extracting(m -> m.get("content").asString()).containsExactly(goal, answer);
    assertThat(messages)
        .extracting(m -> m.get("role").asString())
        .containsExactly("user", "assistant");
    assertThat(messages)
        .allSatisfy(
            m -> {
              assertThat(m.get("kind").asString()).isEqualTo("fork_history");
              assertThat(m.get("references").size()).isZero();
              assertThat(m.path("linkedTaskId").isString()).isFalse();
              assertThat(m.path("operationId").isString()).isFalse();
            });
    var goalAnchor = Map.of("kind", "task_goal", "id", task, "goalRevision", 1);
    for (var test :
        List.of(
            Map.entry(goalAnchor, List.of(goal)),
            Map.entry(
                Map.of("kind", "message", "id", accepted.get("userMessage").get("id").asString()),
                List.of(goal)),
            Map.entry(Map.of("kind", "task_message", "id", stream), List.of(goal, answer)),
            Map.entry(
                Map.of("kind", "message", "id", later.get("userMessage").get("id").asString()),
                List.of(goal, answer, "分支后不应出现")))) {
      var other =
          responseData(
              request(
                  "POST",
                  path + "/forks",
                  token,
                  Map.of("operationId", UUID.randomUUID(), "anchor", test.getKey())));
      var rows =
          responseData(
                  request(
                      "GET", base + "/" + other.get("id").asString() + "/snapshot", token, null))
              .get("messages")
              .valueStream()
              .toList();
      assertThat(rows)
          .extracting(m -> m.get("content").asString())
          .containsExactlyElementsOf(test.getValue());
    }
    var nestedAnchor = Map.of("kind", "message", "id", messages.get(0).get("id").asString());
    var nestedInput = Map.of("operationId", UUID.randomUUID(), "anchor", nestedAnchor);
    var nested = responseData(request("POST", branchPath + "/forks", token, nestedInput));
    var nestedRows =
        responseData(
                request("GET", base + "/" + nested.get("id").asString() + "/snapshot", token, null))
            .get("messages");
    assertThat(nestedRows.size()).isOne();
    assertThat(nestedRows.get(0).get("content").asString()).isEqualTo(goal);
    assertThat(request("POST", path + "/forks", token, nestedInput).statusCode()).isEqualTo(409);
    assertThat(
            request(
                    "POST",
                    path + "/forks",
                    token,
                    Map.of("operationId", UUID.randomUUID(), "anchor", nestedAnchor))
                .statusCode())
        .isEqualTo(404);
    for (var invalid :
        List.of(
            Map.of("kind", "task_goal", "id", task),
            Map.of("kind", "task_answer", "id", task, "goalRevision", 0),
            Map.of("kind", "task_message", "id", stream, "goalRevision", 1),
            Map.of("kind", "tool", "id", task))) {
      assertThat(
              request(
                      "POST",
                      path + "/forks",
                      token,
                      Map.of("operationId", UUID.randomUUID(), "anchor", invalid))
                  .statusCode())
          .isEqualTo(400);
    }
    assertThat(
            request(
                    "POST",
                    path + "/forks",
                    token,
                    Map.of("operationId", "0-0-0-0-1", "anchor", anchor))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request(
                    "POST",
                    path + "/forks",
                    token,
                    Map.of(
                        "operationId",
                        UUID.randomUUID(),
                        "anchor",
                        Map.of("kind", "task_goal", "id", task, "goalRevision", 999)))
                .statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", branchPath + "/schedules", token, null)).size())
        .isZero();
    assertThat(request("POST", path + "/forks", login("bob"), input).statusCode()).isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    path + "/forks",
                    token,
                    Map.of("operationId", operation, "anchor", goalAnchor))
                .statusCode())
        .isEqualTo(409);
    assertThat(request("POST", base, token, Map.of("operationId", operation)).statusCode())
        .isEqualTo(409);
    String followUp = "在分支里继续提问";
    responseData(
        request(
            "POST",
            branchPath + "/messages",
            token,
            Map.of("operationId", UUID.randomUUID(), "content", followUp)));
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () ->
                assertThat(requests)
                    .anySatisfy(
                        payload -> {
                          var inputMessages = payload.path("input");
                          assertThat(inputMessages.toString()).doesNotContain("分支后不应出现");
                          var dialogue = new java.util.ArrayList<String>();
                          for (var item : inputMessages) {
                            String role = item.path("role").asString();
                            var content = item.path("content");
                            if (content.isString()) {
                              dialogue.add(role + "/" + content.asString());
                            } else {
                              for (var part : content) {
                                dialogue.add(role + "/" + part.path("text").asString());
                              }
                            }
                          }
                          assertThat(dialogue)
                              .containsSubsequence(
                                  "user/" + goal, "assistant/" + answer, "user/" + followUp);
                        }));
    assertThat(responseData(request("GET", path + "/snapshot", token, null)).get("tasks").size())
        .isOne();
  }

  @Test
  void forkUsesGoalAndWithdrawalStateAtTheAnchorWhileAnotherTaskRuns() throws Exception {
    String token = login("alice");
    String base = "/api/v1/agent/conversations";
    var source =
        responseData(request("POST", base, token, Map.of("operationId", UUID.randomUUID())));
    String path = base + "/" + source.get("id").asString();
    String running = "流式思考验收：让另一项工作排队";
    String initial = "稍后编辑的初稿";
    String edited = "替换后的排队目标";
    String checkpoint = "在修改前询问进度";
    streamingGate = new CountDownLatch(1);
    try {
      var first =
          responseData(
              request(
                  "POST",
                  path + "/messages",
                  token,
                  Map.of("operationId", UUID.randomUUID(), "content", running)));
      await()
          .atMost(Duration.ofSeconds(60))
          .until(
              () ->
                  requests.stream()
                      .anyMatch(payload -> payload.path("input").toString().contains(running)));
      var queued =
          responseData(
              request(
                  "POST",
                  path + "/messages",
                  token,
                  Map.of("operationId", UUID.randomUUID(), "content", initial)));
      String task = queued.get("task").get("id").asString();
      var before =
          responseData(
              request(
                  "POST",
                  path + "/messages",
                  token,
                  Map.of(
                      "operationId",
                      UUID.randomUUID(),
                      "content",
                      checkpoint,
                      "action",
                      "status_query")));
      String taskPath = "/api/v1/agent/tasks/" + task;
      assertThat(
              request(
                      "PATCH",
                      taskPath,
                      token,
                      Map.of(
                          "operationId",
                          UUID.randomUUID(),
                          "baseRevision",
                          1,
                          "instruction",
                          edited))
                  .statusCode())
          .isEqualTo(200);
      assertThat(
              request(
                      "POST",
                      taskPath + "/queue-action",
                      token,
                      Map.of(
                          "operationId",
                          UUID.randomUUID(),
                          "goalRevision",
                          2,
                          "action",
                          "withdraw"))
                  .statusCode())
          .isEqualTo(200);
      var after =
          responseData(
              request(
                  "POST",
                  path + "/messages",
                  token,
                  Map.of(
                      "operationId",
                      UUID.randomUUID(),
                      "content",
                      "撤回之后",
                      "action",
                      "status_query")));
      var earlier =
          forkContents(
              token,
              base,
              path,
              Map.of("kind", "message", "id", before.get("userMessage").get("id").asString()));
      assertThat(earlier).containsExactly(running, initial, checkpoint);
      var original =
          forkContents(
              token, base, path, Map.of("kind", "task_goal", "id", task, "goalRevision", 1));
      assertThat(original).containsExactly(running, initial);
      var revised =
          forkContents(
              token, base, path, Map.of("kind", "task_goal", "id", task, "goalRevision", 2));
      assertThat(revised).containsExactly(running, edited);
      var withdrawn =
          forkContents(
              token,
              base,
              path,
              Map.of("kind", "message", "id", after.get("userMessage").get("id").asString()));
      assertThat(withdrawn).doesNotContain(initial, edited).endsWith("撤回之后");
      var resume =
          responseData(
              request(
                  "POST",
                  path + "/messages",
                  token,
                  Map.of(
                      "operationId",
                      UUID.randomUUID(),
                      "action",
                      "resume",
                      "content",
                      "继续当前工作",
                      "targetTaskId",
                      first.get("task").get("id").asString(),
                      "expectedGoalRevision",
                      1)));
      assertThat(resume.get("userMessage").get("linkedTaskId").asString())
          .isEqualTo(first.get("task").get("id").asString());
      var hidden = Map.of("kind", "message", "id", resume.get("userMessage").get("id").asString());
      assertThat(
              request(
                      "POST",
                      path + "/forks",
                      token,
                      Map.of("operationId", UUID.randomUUID(), "anchor", hidden))
                  .statusCode())
          .isEqualTo(404);
      // B 和独立消息先于 A 的回答提交，但在客户端排于 A 的整个任务条目之后。
      var next =
          responseData(
              request(
                  "POST",
                  path + "/messages",
                  token,
                  Map.of("operationId", UUID.randomUUID(), "content", "排在 A 之后的任务 B")));
      String firstTask = first.get("task").get("id").asString();
      String nextTask = next.get("task").get("id").asString();
      streamingGate.countDown();
      await()
          .atMost(Duration.ofSeconds(30))
          .untilAsserted(
              () -> {
                var tasks =
                    responseData(request("GET", path + "/snapshot", token, null)).get("tasks");
                assertThat(tasks.valueStream().toList())
                    .anySatisfy(
                        t -> {
                          assertThat(t.get("id").asString()).isEqualTo(nextTask);
                          assertThat(t.get("status").asString()).isEqualTo("completed");
                        });
              });
      var firstAnswer =
          forkContents(
              token, base, path, Map.of("kind", "task_answer", "id", firstTask, "goalRevision", 1));
      assertThat(firstAnswer).containsExactly(running, "直接完成的回答");
      var nextAnswer =
          forkContents(
              token, base, path, Map.of("kind", "task_answer", "id", nextTask, "goalRevision", 1));
      assertThat(nextAnswer)
          .startsWith(running, "直接完成的回答", checkpoint)
          .endsWith("排在 A 之后的任务 B", "直接完成的回答");
    } finally {
      streamingGate.countDown();
    }
  }

  @Test
  void concurrentForkBeyondTheSnapshotMessageLimitFreezesAllEarlierTextOnlyOnce() throws Exception {
    String token = login("alice");
    String base = "/api/v1/agent/conversations";
    String source =
        responseData(request("POST", base, token, Map.of("operationId", UUID.randomUUID())))
            .get("id")
            .asString();
    String path = base + "/" + source;
    try (var conn = database();
        var seed =
            conn.prepareStatement(
                """
        WITH src AS (
          UPDATE agent_conversations SET sequence=502 WHERE id=? RETURNING id,owner_id
        ), messages AS (
          INSERT INTO agent_conversation_messages(id,owner_id,conversation_id,role,kind,content)
          SELECT gen_random_uuid()::text,src.owner_id,src.id,'user','user_input',n::text
          FROM src CROSS JOIN generate_series(1,502) n
          RETURNING *
        )
        INSERT INTO agent_events(event_id,conversation_id,sequence,kind,payload,occurred_at)
        SELECT gen_random_uuid()::text,conversation_id,content::bigint,'message',
          jsonb_build_object('message',jsonb_build_object('id',id,'role',role,'content',content)),
          now() - content::bigint * interval '1 second' FROM messages
        """)) {
      seed.setString(1, source);
      assertThat(seed.executeUpdate()).isEqualTo(502);
    }
    String id;
    try (var conn = database();
        var query =
            conn.prepareStatement(
                "SELECT id FROM agent_conversation_messages WHERE conversation_id=? AND content='501'")) {
      query.setString(1, source);
      try (var rows = query.executeQuery()) {
        assertThat(rows.next()).isTrue();
        id = rows.getString(1);
      }
    }
    var input =
        Map.of("operationId", UUID.randomUUID(), "anchor", Map.of("kind", "message", "id", id));
    var post = buildRequest("POST", path + "/forks", token, input);
    var first = HTTP.sendAsync(post, HttpResponse.BodyHandlers.ofString());
    var second = HTTP.sendAsync(post, HttpResponse.BodyHandlers.ofString());
    String branch = responseData(first.get()).get("id").asString();
    assertThat(responseData(second.get()).get("id").asString()).isEqualTo(branch);
    var frozen = responseData(request("GET", base + "/" + branch + "/snapshot", token, null));
    var messages = frozen.get("messages").valueStream().toList();
    assertThat(messages).hasSize(501);
    for (int index = 0; index < messages.size(); index++) {
      assertThat(messages.get(index).get("content").asString())
          .isEqualTo(String.valueOf(index + 1));
    }
  }

  private static List<String> forkContents(
      String token, String base, String sourcePath, Map<String, ?> anchor) throws Exception {
    var response =
        request(
            "POST",
            sourcePath + "/forks",
            token,
            Map.of("operationId", UUID.randomUUID(), "anchor", anchor));
    assertThat(response.statusCode()).isEqualTo(201);
    var id = responseData(response).get("id").asString();
    return responseData(request("GET", base + "/" + id + "/snapshot", token, null))
        .get("messages")
        .valueStream()
        .map(m -> m.get("content").asString())
        .toList();
  }

  @Test
  void realHttpDefaultsToAgentRejectsOldKindsAndCompletesWithOneModelRequest() throws Exception {
    String token = login("alice");
    String conversation =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations",
                    token,
                    Map.of("operationId", UUID.randomUUID().toString())))
            .get("id")
            .asString();
    String path = "/api/v1/agent/conversations/" + conversation + "/messages";
    var input = new LinkedHashMap<String, Object>();
    input.put("operationId", UUID.randomUUID().toString());
    input.put("content", "无需额外复核即可回答");
    var response = request("POST", path, token, input);
    assertThat(response.statusCode()).isEqualTo(200);
    var accepted = responseData(response);
    assertThat(accepted.get("resolution").asString()).isEqualTo("task_created");
    var task = accepted.get("task");
    assertThat(task.has("kind")).isFalse();
    assertThat(task.has("requestedKind")).isFalse();
    assertThat(responseData(request("POST", path, token, input)).get("task").get("id"))
        .isEqualTo(task.get("id"));
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              var snapshot =
                  responseData(
                      request(
                          "GET",
                          "/api/v1/agent/conversations/" + conversation + "/snapshot",
                          token,
                          null));
              JsonNode current = null;
              for (JsonNode item : snapshot.get("tasks"))
                if (item.get("id").equals(task.get("id"))) current = item;
              assertThat(current).isNotNull();
              assertThat(current.get("status").asString()).isEqualTo("completed");
              assertThat(current.get("answer").asString()).isEqualTo("直接完成的回答");
              assertThat(current.get("modelRequests").asInt()).isEqualTo(1);
            });
    var retired =
        request(
            "POST",
            "/api/v1/agent/conversations/" + conversation + "/tasks",
            token,
            Map.of("operationId", UUID.randomUUID().toString(), "goal", "已下线入口"));
    assertThat(retired.statusCode()).isIn(404, 405);
    for (String invalidAction :
        List.of("agent", "answer", "research", "edit", "collect", "action", "unknown")) {
      var rejected =
          request(
              "POST",
              path,
              token,
              Map.of(
                  "operationId",
                  UUID.randomUUID().toString(),
                  "content",
                  "必须拒绝",
                  "action",
                  invalidAction));
      assertThat(rejected.statusCode()).isEqualTo(400);
      assertThat(JSON.readTree(rejected.body()).get("code").asString()).isEqualTo("invalid_input");
    }
    assertThat(requests).hasSize(1);
    for (JsonNode payload : requests) {
      Set<String> names = new HashSet<>();
      for (JsonNode tool : payload.get("tools")) {
        names.add(tool.get("name").asString());
      }
      assertThat(names)
          .containsExactlyInAnyOrder(
              "open_reference",
              "search_references",
              "search_knowledge",
              "read_document",
              "read_capture",
              "create_capture_note",
              "read_block_source",
              "get_document_capabilities",
              "read_document_blocks",
              "prepare_document_create",
              "prepare_document_edit",
              "inspect_document_candidate",
              "apply_document_candidate",
              "revise_document_candidate",
              "discard_document_candidate",
              "prepare_document_artifact",
              "inspect_document_artifact",
              "revise_document_artifact",
              "discard_document_artifact",
              "read_execution_result",
              "ask_user",
              "load_skill_through_path");
    }
    try (var connection = database();
        var sql = connection.createStatement();
        var results =
            sql.executeQuery("SELECT count(*) FROM agent_events WHERE kind='kind_resolved'")) {
      assertThat(results.next()).isTrue();
      assertThat(results.getInt(1)).isZero();
    }
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(booleans = {true, false})
  void documentCreateOnlyWritesAfterApprovalAndRepeatedOperationHasOneDocument(boolean confirm)
      throws Exception {
    String token = login(confirm ? "alice" : "bob");
    String conversation =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations",
                    token,
                    Map.of("operationId", UUID.randomUUID().toString())))
            .get("id")
            .asString();
    var task =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations/" + conversation + "/messages",
                    token,
                    Map.of("operationId", UUID.randomUUID().toString(), "content", "统一新建页面")))
            .get("task");
    String snapshot = "/api/v1/agent/conversations/" + conversation + "/snapshot";
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              var current = responseData(request("GET", snapshot, token, null)).get("tasks").get(0);
              assertThat(current.get("id")).isEqualTo(task.get("id"));
              assertThat(current.get("status").asString()).isEqualTo("waiting_confirmation");
            });
    var proposal =
        responseData(request("GET", snapshot, token, null))
            .get("tasks")
            .get(0)
            .get("proposals")
            .get(0);
    assertThat(proposal.get("kind").asString()).isEqualTo("document_create");
    String id = proposal.get("id").asString();
    String owner;
    String operation;
    try (var connection = database();
        var sql =
            connection.prepareStatement("SELECT owner_id,body FROM agent_proposals WHERE id=?")) {
      sql.setString(1, id);
      try (var rows = sql.executeQuery()) {
        assertThat(rows.next()).isTrue();
        owner = rows.getString(1);
        operation = JSON.readTree(rows.getString(2)).get("operationId").asString();
      }
    }
    assertDocumentCount(owner, 0);
    var detail = responseData(request("GET", "/api/v1/agent/proposals/" + id, token, null));
    assertThat(detail.get("afterTitle").asString()).isEqualTo("提案新页面");
    assertThat(detail.get("afterMarkdown").asString()).contains("第一段", "加粗格式", "第二段");
    String path = "/api/v1/agent/proposals/" + id + (confirm ? "/confirm" : "/reject");
    assertThat(
            request(
                    "POST",
                    path,
                    token,
                    Map.of("operationId", UUID.randomUUID().toString(), "digest", "0".repeat(64)))
                .statusCode())
        .isEqualTo(409);
    assertDocumentCount(owner, 0);
    var decision =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "digest",
            proposal.get("digest").asString());
    var result = responseData(request("POST", path, token, decision));
    assertThat(result.get("status").asString()).isEqualTo(confirm ? "applied" : "rejected");
    assertDocumentCount(owner, confirm ? 1 : 0);
    if (confirm) {
      var receipt = result.get("receipt");
      assertThat(receipt.get("operationId").asString()).isEqualTo(operation);
      assertThat(receipt.get("action").asString()).isEqualTo("document_create");
      assertThat(responseData(request("POST", path, token, decision)).get("receipt"))
          .isEqualTo(receipt);
      var anotherDecision =
          Map.of(
              "operationId",
              UUID.randomUUID().toString(),
              "digest",
              proposal.get("digest").asString());
      assertThat(responseData(request("POST", path, token, anotherDecision)).get("receipt"))
          .isEqualTo(receipt);
      var document =
          responseData(
              request(
                  "GET", "/api/v1/documents/" + receipt.get("targetId").asString(), token, null));
      assertThat(document.get("title").asString()).isEqualTo("提案新页面");
      var replay =
          responseData(
              request(
                  "POST",
                  "/api/v1/documents",
                  token,
                  Map.of(
                      "operationId",
                      operation,
                      "title",
                      "提案新页面",
                      "content",
                      document.get("content"))));
      assertThat(replay.get("id")).isEqualTo(receipt.get("targetId"));
      var paragraphs = document.get("content").get("editor").get("content");
      assertThat(paragraphs.size()).isEqualTo(2);
      assertThat(paragraphs.get(0).get("type").asString()).isEqualTo("paragraph");
      assertThat(paragraphs.get(0).toString()).contains("第一段", "加粗格式", "bold");
      assertThat(paragraphs.get(1).get("content").get(0).get("text").asString()).isEqualTo("第二段");
      assertDocumentCount(owner, 1);
      try (var connection = database();
          var sql =
              connection.prepareStatement(
                  "SELECT count(*) FROM knowledge_document_creations WHERE owner_id=? AND operation_id=?")) {
        sql.setString(1, owner);
        sql.setString(2, operation);
        try (var rows = sql.executeQuery()) {
          assertThat(rows.next()).isTrue();
          assertThat(rows.getInt(1)).isEqualTo(1);
        }
      }
      await()
          .atMost(Duration.ofSeconds(30))
          .untilAsserted(
              () ->
                  assertThat(
                          responseData(request("GET", snapshot, token, null))
                              .get("tasks")
                              .get(0)
                              .get("status")
                              .asString())
                      .isEqualTo("completed"));
    }
  }

  void assertDocumentCount(String owner, int count) throws Exception {
    try (var connection = database();
        var sql =
            connection.prepareStatement(
                "SELECT count(*) FROM knowledge_documents WHERE owner_id=? AND title='提案新页面'")) {
      sql.setString(1, owner);
      try (var rows = sql.executeQuery()) {
        assertThat(rows.next()).isTrue();
        assertThat(rows.getInt(1)).isEqualTo(count);
      }
    }
  }

  @Test
  void initialSchemaRejectsRemovedTaskAndEventKindsAndDropsLegacySchema() throws Exception {
    String name = "unified_schema_probe";
    try (var connection = database();
        var sql = connection.createStatement()) {
      sql.execute("CREATE DATABASE " + name);
    }
    String url = POSTGRES.getJdbcUrl().replace("/" + POSTGRES.getDatabaseName(), "/" + name);
    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();
    try (var connection =
            DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword());
        var sql = connection.createStatement()) {
      for (String droppedTable :
          List.of(
              "agent_code_artifacts",
              "agent_code_files",
              "agent_code_operations",
              "agent_code_skill_bindings",
              "agent_code_skill_operations",
              "agent_code_skills",
              "agent_code_versions",
              "agent_completion_checks",
              "agent_completion_checks_history",
              "agent_model_settings_operations",
              "blog_static_builds")) {
        try (var checkTable =
            sql.executeQuery("SELECT to_regclass('public." + droppedTable + "')")) {
          assertThat(checkTable.next()).isTrue();
          assertThat(checkTable.getString(1)).as("table %s", droppedTable).isNull();
        }
      }
      for (String v4Table :
          List.of(
              "agent_conversation_messages",
              "agent_task_deliveries",
              "agent_conversation_references",
              "agent_task_material_reads")) {
        try (var checkTable = sql.executeQuery("SELECT to_regclass('public." + v4Table + "')")) {
          assertThat(checkTable.next()).isTrue();
          assertThat(checkTable.getString(1)).as("table %s", v4Table).isNotNull();
        }
      }
      for (String[] droppedColumn :
          List.of(
              new String[] {"agent_model_settings", "legacy_profile_id"},
              new String[] {"agent_model_settings", "current_id"},
              new String[] {"agent_task_capabilities", "legacy"},
              new String[] {"agent_tasks", "rubric"},
              new String[] {"agent_tasks", "requested_kind"},
              new String[] {"agent_tasks", "partial_text"},
              new String[] {"agent_tasks", "execution_outcome"},
              new String[] {"agent_workspace_outputs", "promoted_code_artifact_id"})) {
        try (var checkColumn =
            sql.executeQuery(
                "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='"
                    + droppedColumn[0]
                    + "' AND column_name='"
                    + droppedColumn[1]
                    + "'")) {
          assertThat(checkColumn.next()).isTrue();
          assertThat(checkColumn.getInt(1))
              .as("column %s.%s", droppedColumn[0], droppedColumn[1])
              .isZero();
        }
      }
      sql.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES ('migration-owner','migration-owner','not-a-login-password')");
      sql.execute(
          "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES ('c','migration-owner','c','迁移')");
      sql.execute(
          "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES ('m','openai-compatible','https://example.invalid','server-primary')");
      sql.execute(
          "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES ('m','m','test','v')");
      sql.execute(
          "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,model_id,model_version,kind) VALUES ('agent','c','migration-owner','agent','digest','目标','目标','queued','m','v','agent')");
      sql.execute(
          "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload) VALUES ('valid-history','c','agent',1,'activity','{}')");
      sql.execute(
          "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload) VALUES ('valid-thinking','c','agent',2,'thinking_delta','{\"text\":\"思考\"}')");
      sql.execute(
          "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload) VALUES ('valid-message','c',NULL,3,'message','{}')");
      for (String invalid :
          List.of(
              "kind_resolved", "auto", "unknown", "code_artifact_ready", "code_artifact_failed")) {
        try (var update =
            connection.prepareStatement(
                "UPDATE agent_events SET kind=? WHERE event_id='valid-history'")) {
          update.setString(1, invalid);
          assertThatThrownBy(update::executeUpdate)
              .isInstanceOfSatisfying(
                  SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
        }
      }
      for (String invalid :
          List.of("answer", "research", "edit", "collect", "action", "auto", "unknown")) {
        assertThatThrownBy(
                () ->
                    sql.executeUpdate(
                        "UPDATE agent_tasks SET kind='" + invalid + "' WHERE id='agent'"))
            .isInstanceOfSatisfying(
                SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
      }
      try (var results = sql.executeQuery("SELECT id,kind FROM agent_tasks")) {
        assertThat(results.next()).isTrue();
        assertThat(results.getString(1)).isEqualTo("agent");
        assertThat(results.getString(2)).isEqualTo("agent");
        assertThat(results.next()).isFalse();
      }
      try (var event =
          sql.executeQuery(
              "SELECT kind,payload->>'text',(SELECT count(*) FROM agent_events) FROM agent_events WHERE event_id='valid-thinking'")) {
        assertThat(event.next()).isTrue();
        assertThat(event.getString(1)).isEqualTo("thinking_delta");
        assertThat(event.getString(2)).isEqualTo("思考");
        assertThat(event.getInt(3)).isEqualTo(3);
      }
    }
  }
}
