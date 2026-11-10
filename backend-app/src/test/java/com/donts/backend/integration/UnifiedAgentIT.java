package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.*;
import java.time.Duration;
import java.util.*;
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

  @BeforeAll
  static void configureUnifiedAgent() throws Exception {
    model = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    model.createContext(
        "/v1/chat/completions",
        exchange -> {
          JsonNode payload = JSON.readTree(exchange.getRequestBody().readAllBytes());
          requests.add(payload);
          boolean capture = payload.toString().contains("统一收集审批恢复");
          boolean receipt = false;
          for (JsonNode message : payload.get("messages")) {
            if ("tool".equals(message.path("role").asString())) receipt = true;
          }
          Map<String, Object> delta = Map.of("content", "直接完成的回答");
          String finish = "stop";
          if (capture && !receipt) {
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
                                "create_capture_note",
                                "arguments",
                                "{\"title\":\"待确认的收集\",\"text\":\"确认后才生效\"}"))));
            finish = "tool_calls";
          }
          String chunk =
              JSON.writeValueAsString(
                  Map.of(
                      "id",
                      "unified-test",
                      "choices",
                      List.of(Map.of("index", 0, "delta", delta, "finish_reason", finish))));
          byte[] body =
              ("data: " + chunk + "\n\ndata: [DONE]\n\n").getBytes(StandardCharsets.UTF_8);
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
                "--backend.agent.base-url=http://127.0.0.1:" + model.getAddress().getPort() + "/v1",
                "--backend.agent.api-key=isolated-synthetic-only",
                "--backend.agent.model-name=unified-contract")
            .redirectOutput(log.toFile())
            .start();
    awaitReadiness(log);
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

  @Test
  void v33ConvertsEitherAutoColumnPreservesHistoryAndEnforcesBothKindChecks() throws Exception {
    String name = "unified_migration_probe";
    try (var connection = database();
        var sql = connection.createStatement()) {
      sql.execute("CREATE DATABASE " + name);
    }
    String url = POSTGRES.getJdbcUrl().replace("/" + POSTGRES.getDatabaseName(), "/" + name);
    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .target("32")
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
      for (String kind : List.of("auto", "answer", "research", "edit", "collect", "action")) {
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
      sql.execute("UPDATE agent_tasks SET requested_kind='auto' WHERE id='edit'");
    }
    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();
    try (var connection =
            DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword());
        var sql = connection.createStatement()) {
      try (var results = sql.executeQuery("SELECT id,kind,requested_kind FROM agent_tasks")) {
        int count = 0;
        while (results.next()) {
          String id = results.getString(1);
          assertThat(results.getString(2)).isEqualTo(id.equals("auto") ? "agent" : id);
          assertThat(results.getString(3))
              .isEqualTo(Set.of("auto", "edit").contains(id) ? "agent" : id);
          count++;
        }
        assertThat(count).isEqualTo(6);
      }
      for (String column : List.of("kind", "requested_kind")) {
        for (String invalid : List.of("auto", "unknown")) {
          assertThatThrownBy(
                  () ->
                      sql.executeUpdate(
                          "UPDATE agent_tasks SET "
                              + column
                              + "='"
                              + invalid
                              + "' WHERE id='auto'"))
              .isInstanceOfSatisfying(
                  SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
        }
        assertThat(
                sql.executeUpdate("UPDATE agent_tasks SET " + column + "='agent' WHERE id='auto'"))
            .isEqualTo(1);
      }
    }
  }
}
