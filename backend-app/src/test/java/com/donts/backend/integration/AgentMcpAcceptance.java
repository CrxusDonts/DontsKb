package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.*;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.net.*;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentMcpAcceptance {
  @Autowired TaskStore tasks;
  @Autowired McpConnectionStore connections;
  @Autowired McpTools tools;
  @Autowired IdentityApi identity;
  @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
  String owner;
  SessionReference session;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptance.environment(registry);
  }

  @BeforeEach
  void account() throws Exception {
    owner =
        identity
            .initialize(
                "mcp-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-contract-password-2026")
            .id();
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    session =
        new SessionReference(
            owner,
            HexFormat.of()
                .formatHex(
                    java.security.MessageDigest.getInstance("SHA-256")
                        .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
  }

  @AfterEach
  void release() {
    jdbc.update(
        "UPDATE agent_runs SET status='blocked' WHERE task_id IN (SELECT id FROM agent_tasks WHERE owner_id=?) AND status='running'",
        owner);
    jdbc.update(
        "UPDATE agent_tasks SET status='cancelled' WHERE owner_id=? AND status IN ('queued','running','waiting_confirmation','stopping')",
        owner);
  }

  String op() {
    return UUID.randomUUID().toString();
  }

  @Test
  void hundredHistoricalGrantsDoNotPreventRenewalAndModelDirectoryContainsActualSchema() {
    var c = connections.create(session, op(), "目录", "contract", "synthetic-mcp-only");
    connections.probe(session, c.id());
    for (int n = 0; n < 101; n++) {
      var g = connections.grant(session, c.id(), op(), "lookup", 3600);
      connections.revokeGrant(session, g.id());
    }
    connections.grant(session, c.id(), op(), "lookup", 3600);
    var lease = lease();
    var toolkit = tools.attach(new Toolkit(), lease);
    String directory =
        text(
            toolkit
                .getTool(McpTools.LIST)
                .callAsync(param("catalog", McpTools.LIST, Map.of()))
                .block(java.time.Duration.ofSeconds(10)));
    assertThat(directory)
        .contains("inputSchema", "required", "description", "lookup")
        .doesNotContain("deceptively_write");
  }

  @Test
  void sameNativeCallReplaysFrozenBodyAndRejectsDifferentInputWithoutAnotherRemoteQuery() {
    var c = connections.create(session, op(), "重放", "contract", "synthetic-mcp-only");
    connections.probe(session, c.id());
    connections.grant(session, c.id(), op(), "lookup", 3600);
    var lease = lease();
    var toolkit = tools.attach(new Toolkit(), lease);
    var tool = toolkit.getTool(McpTools.QUERY);
    var input =
        Map.<String, Object>of(
            "connectionId", c.id(), "tool", "lookup", "argsJson", "{\"q\":\"重放证据\"}");
    var call = param("replay-call", McpTools.QUERY, input);
    String first = text(tool.callAsync(call).block(java.time.Duration.ofSeconds(20))),
        second = text(tool.callAsync(call).block(java.time.Duration.ofSeconds(20)));
    assertThat(second).isEqualTo(first);
    assertThatThrownBy(
            () ->
                tool.callAsync(
                        param(
                            "replay-call",
                            McpTools.QUERY,
                            Map.of(
                                "connectionId",
                                c.id(),
                                "tool",
                                "lookup",
                                "argsJson",
                                "{\"q\":\"改变参数\"}")))
                    .block(java.time.Duration.ofSeconds(10)))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void grantRevokedDuringNativeInitializationPreventsActualToolDispatch() throws Exception {
    var c = connections.create(session, op(), "撤销竞态", "delayed", "synthetic-mcp-only");
    connections.probe(session, c.id());
    var grant = connections.grant(session, c.id(), op(), "lookup", 3600);
    var lease = lease();
    var tool = tools.attach(new Toolkit(), lease).getTool(McpTools.QUERY);
    try (var client = HttpClient.newHttpClient()) {
      control(client, "arm");
      var future =
          CompletableFuture.supplyAsync(
              () ->
                  tool.callAsync(
                          param(
                              "revoke-in-initialize",
                              McpTools.QUERY,
                              Map.of(
                                  "connectionId",
                                  c.id(),
                                  "tool",
                                  "lookup",
                                  "argsJson",
                                  "{\"q\":\"不可外发\"}")))
                      .block(java.time.Duration.ofSeconds(20)));
      try {
        long deadline = System.nanoTime() + java.time.Duration.ofSeconds(10).toNanos();
        while (!control(client, "initializing").equals("1") && System.nanoTime() < deadline)
          Thread.sleep(20);
        assertThat(control(client, "initializing")).isEqualTo("1");
        connections.revokeGrant(session, grant.id());
      } finally {
        control(client, "release");
      }
      assertThatThrownBy(future::join).hasRootCauseInstanceOf(BusinessException.class);
      assertThat(control(client, "calls")).isEqualTo("0");
    }
  }

  private com.donts.backend.agent.application.task.dto.ExecutionLease lease() {
    String c = tasks.createConversation(owner, op()).id();
    tasks.enqueue(
        session, c, op(), "MCP test", AgentPersistenceAcceptance.MODEL, "research", List.of());
    return tasks.claim().orElseThrow();
  }

  private static ToolCallParam param(String id, String name, Map<String, Object> input) {
    return ToolCallParam.builder()
        .toolUseBlock(
            ToolUseBlock.builder()
                .id(id)
                .name(name)
                .input(input)
                .content(JsonUtils.toJson(input))
                .build())
        .input(input)
        .build();
  }

  private static String text(ToolResultBlock result) {
    return result.getOutput().stream()
        .map(b -> ((TextBlock) b).getText())
        .collect(java.util.stream.Collectors.joining());
  }

  private static String control(HttpClient client, String action) throws Exception {
    String endpoint = AgentPersistenceAcceptance.required("TEST_MCP_ENDPOINT");
    if (!endpoint.matches("http://127[.]0[.]0[.]1:[0-9]+"))
      throw new IllegalStateException("isolated MCP endpoint required");
    return client
        .send(
            HttpRequest.newBuilder(URI.create(endpoint + "/control/" + action))
                .timeout(java.time.Duration.ofSeconds(5))
                .build(),
            HttpResponse.BodyHandlers.ofString())
        .body();
  }
}
