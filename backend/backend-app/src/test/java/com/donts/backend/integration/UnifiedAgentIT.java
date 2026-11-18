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

  @BeforeAll
  static void configureUnifiedAgent() throws Exception {
    model = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    model.createContext(
        "/v1/chat/completions",
        exchange -> {
          JsonNode payload = JSON.readTree(exchange.getRequestBody().readAllBytes());
          requests.add(payload);
          boolean thinking = payload.toString().contains("流式思考验收");
          boolean overflow = payload.toString().contains("思考字节超限");
          boolean create = payload.toString().contains("统一新建页面");
          boolean capture = payload.toString().contains("统一收集审批恢复");
          boolean receipt = false;
          for (JsonNode message : payload.get("messages")) {
            if ("tool".equals(message.path("role").asString())) receipt = true;
          }
          Map<String, Object> delta = Map.of("content", "直接完成的回答");
          String finish = "stop";
          if ((capture || create) && !receipt) {
            delta =
                Map.of(
                    "tool_calls",
                    List.of(
                        Map.of(
                            "index",
                            0,
                            "id",
                            "capture-call",
                            "type",
                            "function",
                            "function",
                            Map.of(
                                "name",
                                create ? "prepare_document_create" : "create_capture_note",
                                "arguments",
                                create
                                    ? "{\"title\":\"提案新页面\",\"markdown\":\"第一段 **字面格式**\\n段内换行\\n\\n第二段\"}"
                                    : "{\"title\":\"待确认的收集\",\"text\":\"确认后才生效\"}"))));
            finish = "tool_calls";
          }
          String chunk =
              JSON.writeValueAsString(
                  Map.of(
                      "id",
                      "unified-test",
                      "choices",
                      List.of(Map.of("index", 0, "delta", delta, "finish_reason", finish))));
          var stream = new StringBuilder();
          if (thinking) {
            try {
              if (!streamingGate.await(10, TimeUnit.SECONDS))
                throw new IOException("SSE observer not ready");
            } catch (InterruptedException error) {
              Thread.currentThread().interrupt();
              throw new IOException(error);
            }
            List<String> thoughts =
                overflow ? List.of("思".repeat(21845) + "a", "💡", "x") : List.of("先分析问题", "再核对材料");
            for (String thought : thoughts) {
              String reasoning =
                  JSON.writeValueAsString(
                      Map.of(
                          "id",
                          "unified-test",
                          "choices",
                          List.of(
                              Map.of("index", 0, "delta", Map.of("reasoning_content", thought)))));
              stream.append("data: ").append(reasoning).append("\n\n");
            }
          }
          stream.append("data: ").append(chunk).append("\n\ndata: [DONE]\n\n");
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
    String token = login("alice");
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
                    "baseUrl",
                    "http://127.0.0.1:" + model.getAddress().getPort() + "/v1",
                    "modelName",
                    "unified-contract",
                    "apiKey",
                    "isolated-synthetic-only",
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

  @AfterAll
  static void stopModel() {
    if (model != null) model.stop(0);
  }

  @BeforeEach
  void clearRequests() {
    requests.clear();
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
                      "/api/v1/agent/conversations/" + conversation + "/tasks",
                      token,
                      Map.of(
                          "operationId",
                          UUID.randomUUID().toString(),
                          "goal",
                          "流式思考验收" + (overflow ? "思考字节超限" : "正常"))))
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
          assertThat(reading.get(2, TimeUnit.SECONDS))
              .containsExactlyElementsOf(
                  overflow
                      ? List.of("thinking_delta", "message_delta")
                      : List.of("thinking_delta", "thinking_delta", "message_delta"));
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
              connection.prepareStatement(
                  "SELECT partial_text,thinking_bytes FROM agent_tasks WHERE id=?")) {
        query.setString(1, task);
        try (var result = query.executeQuery()) {
          assertThat(result.next()).isTrue();
          assertThat(result.getString(1)).isEqualTo("直接完成的回答");
          assertThat(result.getInt(2)).isEqualTo(overflow ? 65537 : 30);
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
          assertThat(kinds)
              .containsExactlyElementsOf(
                  overflow
                      ? List.of("thinking_delta", "message_delta")
                      : List.of("thinking_delta", "thinking_delta", "message_delta"));
          assertThat(thoughts.toString())
              .isEqualTo(overflow ? "思".repeat(21845) + "a" : "先分析问题再核对材料");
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
                "/api/v1/agent/conversations/" + conversation + "/tasks",
                token,
                Map.of("operationId", UUID.randomUUID().toString(), "goal", "统一收集审批恢复")));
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
        var results = sql.executeQuery("SELECT count(*) FROM captures WHERE user_title='待确认的收集'")) {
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
        var results = sql.executeQuery("SELECT count(*) FROM captures WHERE user_title='待确认的收集'")) {
      assertThat(results.next()).isTrue();
      assertThat(results.getInt(1)).isEqualTo(1);
    }
    assertThat(requests).hasSize(2);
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
    String path = "/api/v1/agent/conversations/" + conversation + "/tasks";
    for (boolean explicit : List.of(false, true)) {
      var input = new LinkedHashMap<String, Object>();
      input.put("operationId", UUID.randomUUID().toString());
      input.put("goal", "无需额外复核即可回答");
      if (explicit) input.put("kind", "agent");
      var response = request("POST", path, token, input);
      assertThat(response.statusCode()).isEqualTo(202);
      var task = responseData(response);
      assertThat(task.get("kind").asString()).isEqualTo("agent");
      assertThat(responseData(request("POST", path, token, input)).get("id"))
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
    }
    for (String kind :
        List.of("auto", "answer", "research", "edit", "collect", "action", "unknown")) {
      var response =
          request(
              "POST",
              path,
              token,
              Map.of("operationId", UUID.randomUUID().toString(), "goal", "必须拒绝", "kind", kind));
      assertThat(response.statusCode()).isEqualTo(400);
      assertThat(JSON.readTree(response.body()).get("code").asString()).isEqualTo("invalid_input");
    }
    assertThat(requests).hasSize(2);
    for (JsonNode payload : requests) {
      Set<String> names = new HashSet<>();
      for (JsonNode tool : payload.get("tools"))
        names.add(tool.get("function").get("name").asString());
      assertThat(names)
          .containsExactlyInAnyOrder(
              "search_knowledge",
              "read_document",
              "read_document_structure",
              "prepare_document_edit",
              "prepare_document_create",
              "read_capture",
              "create_capture_note",
              "list_connection_tools",
              "query_connection",
              "list_connection_actions",
              "prepare_connection_action");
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
                "/api/v1/agent/conversations/" + conversation + "/tasks",
                token,
                Map.of("operationId", UUID.randomUUID().toString(), "goal", "统一新建页面")));
    String snapshot = "/api/v1/agent/conversations/" + conversation + "/snapshot";
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              var current = responseData(request("GET", snapshot, token, null)).get("tasks").get(0);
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
    assertThat(detail.get("afterMarkdown").asString()).isEqualTo("第一段 **字面格式**\n段内换行\n\n第二段");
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
      assertThat(paragraphs.get(0).get("content").get(0).get("text").asString())
          .isEqualTo("第一段 **字面格式**\n段内换行");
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
  void initialSchemaRejectsRemovedTaskAndEventKindsWithoutChangingValidHistory() throws Exception {
    String name = "unified_schema_probe";
    try (var connection = database();
        var sql = connection.createStatement()) {
      sql.execute("CREATE DATABASE " + name);
    }
    String url = POSTGRES.getJdbcUrl().replace("/" + POSTGRES.getDatabaseName(), "/" + name);
    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .target("3")
        .load()
        .migrate();
    try (var connection =
            DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword());
        var sql = connection.createStatement()) {
      sql.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES ('migration-owner','migration-owner','not-a-login-password')");
      sql.execute(
          "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES ('c','migration-owner','c','迁移')");
      sql.execute(
          "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES ('m','openai-compatible','https://example.invalid','server-primary')");
      sql.execute(
          "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES ('m','m','test','v')");
      for (String kind : List.of("agent", "answer", "research", "edit", "collect", "action")) {
        try (var insert =
            connection.prepareStatement(
                "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,model_id,model_version,kind,requested_kind) VALUES (?,'c','migration-owner',?,'digest','目标','目标','queued','m','v',?,?)")) {
          insert.setString(1, kind);
          insert.setString(2, kind);
          insert.setString(3, kind);
          insert.setString(4, kind);
          insert.executeUpdate();
        }
      }
      sql.execute(
          "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload) VALUES ('valid-history','c','answer',1,'activity','{\"kind\":\"answer\",\"reason\":\"历史判断\",\"fallback\":false}')");
      sql.execute(
          "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload) VALUES ('valid-thinking','c','agent',2,'thinking_delta','{\"text\":\"思考\"}')");
      sql.execute(
          "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until) VALUES ('valid-run','answer',1,'completed',now())");
      sql.execute(
          "INSERT INTO agent_completion_checks(id,task_id,run_id,goal_revision,rubric,draft) VALUES ('valid-check','answer','valid-run',1,'{\"covered\":true}','历史草稿')");
    }
    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();
    try (var connection =
            DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword());
        var sql = connection.createStatement()) {
      try (var checkTable =
          sql.executeQuery("SELECT to_regclass('public.agent_completion_checks')")) {
        assertThat(checkTable.next()).isTrue();
        assertThat(checkTable.getString(1)).isNull();
      }
      try (var archived =
          sql.executeQuery(
              "SELECT task_id,run_id,draft,rubric->>'covered' FROM agent_completion_checks_history WHERE id='valid-check'")) {
        assertThat(archived.next()).isTrue();
        assertThat(archived.getString(1)).isEqualTo("answer");
        assertThat(archived.getString(2)).isEqualTo("valid-run");
        assertThat(archived.getString(3)).isEqualTo("历史草稿");
        assertThat(archived.getString(4)).isEqualTo("true");
        assertThat(archived.next()).isFalse();
      }
      try (var results = sql.executeQuery("SELECT id,kind,requested_kind FROM agent_tasks")) {
        int count = 0;
        while (results.next()) {
          assertThat(results.getString(2)).isEqualTo("agent");
          assertThat(results.getString(3)).isEqualTo("agent");
          count++;
        }
        assertThat(count).isEqualTo(6);
      }
      for (String invalid : List.of("kind_resolved", "auto", "unknown")) {
        try (var update =
            connection.prepareStatement(
                "UPDATE agent_events SET kind=? WHERE event_id='valid-history'")) {
          update.setString(1, invalid);
          assertThatThrownBy(update::executeUpdate)
              .isInstanceOfSatisfying(
                  SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
        }
      }
      for (String column : List.of("kind", "requested_kind")) {
        for (String invalid :
            List.of("answer", "research", "edit", "collect", "action", "auto", "unknown")) {
          assertThatThrownBy(
                  () ->
                      sql.executeUpdate(
                          "UPDATE agent_tasks SET "
                              + column
                              + "='"
                              + invalid
                              + "' WHERE id='agent'"))
              .isInstanceOfSatisfying(
                  SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
        }
      }
      try (var results = sql.executeQuery("SELECT id,kind,requested_kind FROM agent_tasks")) {
        int count = 0;
        while (results.next()) {
          assertThat(results.getString(2)).isEqualTo("agent");
          assertThat(results.getString(3)).isEqualTo("agent");
          count++;
        }
        assertThat(count).isEqualTo(6);
      }
      try (var event =
          sql.executeQuery(
              "SELECT kind,payload::text FROM agent_events WHERE event_id='valid-history'")) {
        assertThat(event.next()).isTrue();
        assertThat(event.getString(1)).isEqualTo("activity");
        assertThat(JSON.readTree(event.getString(2)))
            .isEqualTo(
                JSON.readTree("{\"kind\":\"answer\",\"reason\":\"历史判断\",\"fallback\":false}"));
        assertThat(event.next()).isFalse();
      }
      try (var event =
          sql.executeQuery(
              "SELECT kind,payload->>'text',(SELECT count(*) FROM agent_events) FROM agent_events WHERE event_id='valid-thinking'")) {
        assertThat(event.next()).isTrue();
        assertThat(event.getString(1)).isEqualTo("thinking_delta");
        assertThat(event.getString(2)).isEqualTo("思考");
        assertThat(event.getInt(3)).isEqualTo(2);
      }
    }
  }
}
