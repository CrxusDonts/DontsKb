package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.schedule.AgentSchedules;
import com.donts.backend.agent.application.schedule.ScheduleDispatch;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import com.sun.net.httpserver.HttpServer;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentApprovalModeIT {
  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired ModelProviders providers;
  @Autowired ConversationStore conversations;
  @Autowired AgentService agent;
  @Autowired TaskStore tasks;
  @Autowired CapabilityStore capabilities;
  @Autowired TaskDelivery delivery;
  @Autowired AgentSchedules schedules;
  @Autowired ScheduleDispatch dispatch;
  @Autowired McpConnectionStore connections;
  @Autowired ExternalActionStore external;
  @Autowired ApprovalStore proposals;
  @Autowired ApprovalService approvals;
  @Autowired McpGateway gateway;
  @Autowired JdbcTemplate jdbc;
  @LocalServerPort int port;

  private static HttpServer mcpServer;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) throws Exception {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
    mcpServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    mcpServer.createContext(
        "/action-mcp",
        exchange -> {
          byte[] reqBytes = exchange.getRequestBody().readAllBytes();
          var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
          var payload = mapper.readTree(reqBytes);
          if (!payload.has("id")) {
            exchange.sendResponseHeaders(202, -1);
            exchange.close();
            return;
          }
          String method = payload.path("method").asText();
          Map<String, Object> result =
              switch (method) {
                case "initialize" ->
                    Map.of(
                        "protocolVersion",
                        "2024-11-05",
                        "capabilities",
                        Map.of("tools", Map.of()),
                        "serverInfo",
                        Map.of("name", "synthetic-mcp", "version", "1"));
                case "tools/list" ->
                    Map.of(
                        "tools",
                        java.util.List.of(
                            Map.of(
                                "name",
                                "publish_note",
                                "description",
                                "发布说明",
                                "inputSchema",
                                Map.of(
                                    "type",
                                    "object",
                                    "properties",
                                    Map.of("text", Map.of("type", "string")),
                                    "required",
                                    java.util.List.of("text")),
                                "annotations",
                                Map.of("readOnlyHint", false))));
                default ->
                    Map.of("content", java.util.List.of(Map.of("type", "text", "text", "ok")));
              };
          byte[] resp =
              mapper.writeValueAsBytes(
                  Map.of("jsonrpc", "2.0", "id", payload.get("id"), "result", result));
          exchange.getResponseHeaders().set("Content-Type", "application/json");
          exchange.sendResponseHeaders(200, resp.length);
          try (OutputStream out = exchange.getResponseBody()) {
            out.write(resp);
          }
        });
    mcpServer.start();
    int mcpPort = mcpServer.getAddress().getPort();
    registry.add(
        "backend.agent.mcp.profiles.actions.url",
        () -> "http://127.0.0.1:" + mcpPort + "/action-mcp");
    registry.add("backend.agent.mcp.profiles.actions.allow-loopback-http", () -> "true");
    registry.add("backend.agent.mcp.profiles.actions.write-tools.publish_note.risk", () -> "high");
    registry.add(
        "backend.agent.mcp.master-keys.v1", () -> "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
  }

  @AfterAll
  static void stopMcpServer() {
    if (mcpServer != null) {
      mcpServer.stop(0);
    }
  }

  @Test
  void approvalSettingsConversationToggleExpectedModeCheckScheduleAndMcpAutoEnqueueWorkEndToEnd()
      throws Exception {
    String owner =
        identity
            .initialize("bypass-" + uuid().substring(0, 10), "isolated-bypass-password-2026")
            .id();
    String token = StpUtil.getStpLogic().createLoginSession(owner);
    SessionReference session = session(owner, token);
    PersonalModelFixture.select(providers, profiles, owner);
    var conn =
        connections.create(session, uuid(), "外部发布", "actions", null, "bearer", "synthetic-mcp");
    connections.probe(session, conn.id());
    McpBusinessFixtures.authorize(jdbc, owner, conn.id(), "publish_note");

    // 1. 账号默认设置：初始为 default (rev=0) -> CAS 保存 bypass (rev=1) -> 幂等重放
    String getInitial = http("GET", "/api/v1/agent/approval-settings", token, null, 200);
    assertThat(getInitial).contains("\"defaultMode\":\"default\"", "\"revision\":0");

    String opSettings = uuid();
    String saveBody =
        "{\"operationId\":\"" + opSettings + "\",\"baseRevision\":0,\"defaultMode\":\"bypass\"}";
    String saved = http("PUT", "/api/v1/agent/approval-settings", token, saveBody, 200);
    assertThat(saved).contains("\"defaultMode\":\"bypass\"", "\"revision\":1");
    assertThat(http("PUT", "/api/v1/agent/approval-settings", token, saveBody, 200))
        .contains("\"defaultMode\":\"bypass\"", "\"revision\":1");
    http(
        "PUT",
        "/api/v1/agent/approval-settings",
        token,
        "{\"operationId\":\"" + opSettings + "\",\"baseRevision\":0,\"defaultMode\":\"default\"}",
        409);

    // 2. 新建对话继承 bypass，显式 initialApprovalMode 覆盖，分支继承来源会话模式
    String opCreateBypass = uuid();
    String inheritedConv =
        http(
            "POST",
            "/api/v1/agent/conversations",
            token,
            "{\"operationId\":\"" + opCreateBypass + "\"}",
            201);
    assertThat(inheritedConv).contains("\"approvalMode\":\"bypass\"");

    String opCreateExplicit = uuid();
    String explicitConvJson =
        http(
            "POST",
            "/api/v1/agent/conversations",
            token,
            "{\"operationId\":\"" + opCreateExplicit + "\",\"initialApprovalMode\":\"default\"}",
            201);
    assertThat(explicitConvJson).contains("\"approvalMode\":\"default\"");
    String convId = extractJsonField(explicitConvJson, "id");

    // 切回 default 不影响已建 bypass 会话，并核对分支继承当前模式
    http(
        "PUT",
        "/api/v1/agent/approval-settings",
        token,
        "{\"operationId\":\"" + uuid() + "\",\"baseRevision\":1,\"defaultMode\":\"default\"}",
        200);

    // 3. 切换会话审批模式 -> 推送 approval_mode_changed SSE 事件
    String updatedConv =
        http(
            "PUT",
            "/api/v1/agent/conversations/" + convId + "/approval-mode",
            token,
            "{\"approvalMode\":\"bypass\"}",
            200);
    assertThat(updatedConv).contains("\"approvalMode\":\"bypass\"");
    Integer changedEvents =
        jdbc.queryForObject(
            "SELECT count(*) FROM agent_events WHERE conversation_id=? AND kind='approval_mode_changed' AND payload->>'approvalMode'='bypass'",
            Integer.class,
            convId);
    assertThat(changedEvents).isEqualTo(1);

    // 4. POST /messages expectedApprovalMode 冲突返回 409，匹配成功并冻结进 CapabilitySnapshot
    http(
        "POST",
        "/api/v1/agent/conversations/" + convId + "/messages",
        token,
        "{\"operationId\":\""
            + uuid()
            + "\",\"content\":\"创建文章\",\"action\":\"new_task\",\"expectedApprovalMode\":\"default\"}",
        409);

    String acceptedJson =
        http(
            "POST",
            "/api/v1/agent/conversations/" + convId + "/messages",
            token,
            "{\"operationId\":\""
                + uuid()
                + "\",\"content\":\"执行外部写入\",\"action\":\"new_task\",\"expectedApprovalMode\":\"bypass\"}",
            200);
    assertThat(acceptedJson).contains("\"resolution\":\"task_created\"");

    RunLease lease = tasks.claim().orElseThrow();
    CapabilitySnapshot frozen = capabilities.find(owner, lease.taskId()).orElseThrow();
    assertThat(frozen.approvalMode()).isEqualTo(ApprovalMode.BYPASS);

    // 分支对话继承来源会话的 bypass 模式
    var anchorMsg = conversations.snapshot(owner, convId).messages().getFirst();
    var forked =
        conversations.forkConversation(
            session, convId, uuid(), new ForkAnchor("message", anchorMsg.id(), null));
    assertThat(forked.approvalMode()).isEqualTo("bypass");

    // 5. MybatisTaskStore.finish() 在 WAITING_CONFIRMATION 时自动入队 Bypass 标记的 mcp_action
    McpActionContent actionContent =
        gateway.actionContent(
            connections.resolveAction(lease, conn.id(), "publish_note"),
            "publish_note",
            Map.of("text", "Bypass MCP 自动派发测试"));
    ProposalSummary mcpProposal = external.prepare(lease, "mcp-bypass-call", actionContent);
    external.markAutoApproved(lease, mcpProposal.id());
    assertThat(proposals.inspect(owner, mcpProposal.id()).autoApproved()).isTrue();

    String futureSchedule = Instant.now().plusSeconds(600).toString();
    String scheduleId =
        schedules
            .create(lease, "sched-bypass", "定时整理", "once", futureSchedule, null, "Asia/Shanghai")
            .id();

    tasks.finish(lease, null, "approval_required");

    ProposalSummary afterFinish = proposals.inspect(owner, mcpProposal.id());
    assertThat(afterFinish.status()).isEqualTo("executing");
    Integer enqueuedOps =
        jdbc.queryForObject(
            "SELECT count(*) FROM agent_external_operations WHERE proposal_id=?",
            Integer.class,
            mcpProposal.id());
    assertThat(enqueuedOps).isEqualTo(1);

    // 清理本任务后再测 ScheduleDispatch 冻结会话当前 approval_mode
    jdbc.update(
        "UPDATE agent_runs SET status='cancelled' WHERE task_id=? AND status='running'",
        lease.taskId());
    jdbc.update("UPDATE agent_tasks SET status='cancelled' WHERE id=?", lease.taskId());

    // 6. ScheduleDispatch 触发的定时任务冻结会话当前 approval_mode
    jdbc.update(
        "UPDATE agent_schedules SET next_run_at = now() - interval '5 seconds' WHERE id = ?",
        scheduleId);
    dispatch.poll();
    String scheduledTaskId =
        jdbc.queryForObject(
            "SELECT id FROM agent_tasks WHERE schedule_id=?", String.class, scheduleId);
    assertThat(capabilities.find(owner, scheduledTaskId).orElseThrow().approvalMode())
        .isEqualTo(ApprovalMode.BYPASS);

    http(
        "PUT",
        "/api/v1/agent/conversations/" + convId + "/approval-mode",
        token,
        "{\"approvalMode\":\"invalid_mode\"}",
        400);
  }

  private String http(String method, String path, String token, String body, int expectedStatus)
      throws Exception {
    HttpRequest.Builder req =
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .header("Authorization", "Bearer " + token);
    if (body == null) {
      req.method(method, HttpRequest.BodyPublishers.noBody());
    } else {
      req.header("Content-Type", "application/json")
          .method(method, HttpRequest.BodyPublishers.ofString(body));
    }
    HttpResponse<String> response =
        HttpClient.newHttpClient().send(req.build(), HttpResponse.BodyHandlers.ofString());
    assertThat(response.statusCode()).isEqualTo(expectedStatus);
    return response.body();
  }

  private static String extractJsonField(String json, String field) throws Exception {
    var tree = new com.fasterxml.jackson.databind.ObjectMapper().readTree(json);
    return tree.path("data").path(field).asText();
  }

  private static SessionReference session(String owner, String token) throws Exception {
    String digest =
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
    return new SessionReference(owner, digest);
  }

  private static String uuid() {
    return UUID.randomUUID().toString();
  }
}
