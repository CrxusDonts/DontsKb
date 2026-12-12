package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.ToolSearch;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthPending;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthStates;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthTokens;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import reactor.core.publisher.Mono;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentMcpAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired McpConnectionStore connections;
  @Autowired McpOAuthStates oauthStates;
  @Autowired ToolSearch toolSearch;
  @Autowired McpCallToolHandler mcpCall;
  @Autowired com.donts.backend.agent.application.mcp.McpBusinessAccess businessAccess;
  @Autowired IdentityApi identity;
  @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
  String owner;
  SessionReference session;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptanceIT.environment(registry);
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
    String endpoint = AgentPersistenceAcceptanceIT.required("TEST_MCP_ENDPOINT");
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

  @BeforeEach
  void account() throws Exception {
    owner =
        identity
            .initialize(
                "mcp-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-contract-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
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
  void remoteConnectionCreationIsIdempotentAndRevokedRowsNoLongerConsumeQuota() {
    String operation = op();
    String endpoint = "https://mcp.example.org/public";
    var created =
        connections.create(session, operation, "Public", "custom", endpoint, "none", null);
    assertThat(created.endpoint()).isEqualTo(endpoint);
    assertThat(connections.create(session, operation, "Public", "custom", endpoint, "none", null))
        .isEqualTo(created);
    assertThatThrownBy(
            () ->
                connections.create(session, operation, "Changed", "custom", endpoint, "none", null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                connections.create(
                    session, op(), "Local", "custom", "http://127.0.0.1/mcp", "none", null))
        .isInstanceOf(BusinessException.class);
    connections.revoke(session, created.id());
    assertThat(connections.list(owner)).isEmpty();
    var github =
        connections.create(
            session, op(), "GitHub", "github", null, "bearer", "synthetic-only-token");
    assertThat(github.endpoint()).isEqualTo(McpGateway.GITHUB_ENDPOINT);
    assertThat(github.credentialConfigured()).isTrue();
    String stored =
        jdbc.queryForObject(
            "SELECT credential FROM agent_mcp_connections WHERE id=?", String.class, github.id());
    assertThat(stored).startsWith("v1:").doesNotContain("synthetic-only-token");
  }

  @Test
  void remoteOauthStateIsOneUseAndNewerAttemptOrRevocationFencesTheCallback() {
    var connection = connections.create(session, op(), "GitHub", "github", null, "oauth", null);
    String firstHash = "a".repeat(64);
    var first = oauthAttempt(connection.id(), firstHash, 2);
    oauthStates.save(first);
    assertThat(connections.list(owner).getFirst().authorizationStatus()).isEqualTo("pending");
    assertThat(oauthStates.consume(firstHash)).isNotNull();
    assertThat(oauthStates.consume(firstHash)).isNull();

    String secondHash = "b".repeat(64);
    var second = oauthAttempt(connection.id(), secondHash, 3);
    oauthStates.save(second);
    assertThatThrownBy(
            () -> oauthStates.complete(first, new McpOAuthTokens("superseded", null, null)))
        .isInstanceOf(BusinessException.class);
    assertThat(oauthStates.consume(secondHash)).isNotNull();
    connections.revoke(session, connection.id());
    assertThatThrownBy(
            () -> oauthStates.complete(second, new McpOAuthTokens("revoked", null, null)))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT credential FROM agent_mcp_connections WHERE id=?",
                String.class,
                connection.id()))
        .isNull();
  }

  @Test
  void remoteOauthRefreshIsExclusiveAndCompletedTokensAdvanceTheFence() {
    var connection = connections.create(session, op(), "GitHub", "github", null, "oauth", null);
    var pending = oauthAttempt(connection.id(), "c".repeat(64), 2);
    oauthStates.save(pending);
    oauthStates.consume(pending.stateHash());
    oauthStates.complete(
        pending,
        new McpOAuthTokens("expired-opaque", "refresh-opaque", Instant.now().minusSeconds(1)));
    var previous = oauthStates.connection(owner, connection.id());
    assertThat(previous.refreshCredential()).isEqualTo("refresh-opaque");
    var reauth = oauthAttempt(connection.id(), "d".repeat(64), previous.revision() + 1);
    oauthStates.save(reauth);
    assertThat(oauthStates.consume(reauth.stateHash())).isNotNull();
    var expired = oauthStates.connection(owner, connection.id());
    assertThat(oauthStates.claimRefresh(expired, op())).isFalse();
    oauthStates.release(reauth);
    assertThat(oauthStates.claimRefresh(expired, op())).isTrue();
    assertThat(oauthStates.claimRefresh(expired, op())).isFalse();
    String activeClaim =
        jdbc.queryForObject(
            "SELECT oauth_refresh_nonce FROM agent_mcp_connections WHERE id=?",
            String.class,
            connection.id());
    assertThatThrownBy(
            () ->
                oauthStates.completeRefresh(
                    expired, op(), new McpOAuthTokens("invalid", null, null)))
        .isInstanceOf(BusinessException.class);
    oauthStates.completeRefresh(
        expired,
        activeClaim,
        new McpOAuthTokens("new-access", "rotated-refresh", Instant.now().plusSeconds(3600)));
    var updated = oauthStates.connection(owner, connection.id());
    assertThat(updated.credential()).isEqualTo("new-access");
    assertThat(updated.refreshCredential()).isEqualTo("rotated-refresh");
    assertThat(updated.revision()).isEqualTo(expired.revision() + 1);
    assertThat(oauthStates.claimRefresh(expired, op())).isFalse();
  }

  private McpOAuthPending oauthAttempt(String id, String state, long revision) {
    return McpOAuthPending.builder()
        .stateHash(state)
        .ownerId(owner)
        .connectionId(id)
        .sessionDigest(session.digest())
        .revision(revision)
        .issuer("https://github.com/login/oauth")
        .tokenEndpoint("https://github.com/login/oauth/access_token")
        .verifierCiphertext("fixture")
        .expiresAt(Instant.now().plusSeconds(60))
        .build();
  }

  @Test
  void hundredHistoricalGrantsDoNotPreventRenewalAndModelDirectoryContainsActualSchema() {
    var c =
        connections.create(session, op(), "目录", "contract", null, "bearer", "synthetic-mcp-only");
    connections.probe(session, c.id());
    for (int n = 0; n < 101; n++) {
      String grant = McpBusinessFixtures.authorize(jdbc, owner, c.id(), "lookup");
      businessAccess.revoke(session, grant);
    }
    McpBusinessFixtures.authorize(jdbc, owner, c.id(), "lookup");
    var lease = lease();
    var toolkit = toolSearch.toolkit(lease, java.util.Set.of(AgentToolNames.MCP_CALL), false);
    String directory =
        text(
            toolkit
                .getTool(AgentToolNames.TOOL_SEARCH)
                .callAsync(
                    param(
                        "catalog",
                        AgentToolNames.TOOL_SEARCH,
                        Map.of("query", "lookup", "kind", "read")))
                .block(java.time.Duration.ofSeconds(10)));
    assertThat(directory)
        .contains("inputSchema", "required", "description", "lookup")
        .doesNotContain("deceptively_write");
  }

  @Test
  void sameNativeCallReplaysFrozenBodyAndRejectsDifferentInputWithoutAnotherRemoteQuery() {
    var c =
        connections.create(session, op(), "重放", "contract", null, "bearer", "synthetic-mcp-only");
    connections.probe(session, c.id());
    McpBusinessFixtures.authorize(jdbc, owner, c.id(), "lookup");
    var lease = lease();
    var toolkit = mcpCall.toolkit(lease, ApprovalMode.DEFAULT, null);
    var tool = toolkit.getTool(AgentToolNames.MCP_CALL);
    var input =
        Map.<String, Object>of(
            "mode",
            "query",
            "connectionId",
            c.id(),
            "toolName",
            "lookup",
            "arguments",
            Map.of("q", "重放证据"));
    var call = param("replay-call", AgentToolNames.MCP_CALL, input);
    String first = text(tool.callAsync(call).block(java.time.Duration.ofSeconds(20))),
        second = text(tool.callAsync(call).block(java.time.Duration.ofSeconds(20)));
    assertThat(second).isEqualTo(first);
    ToolCallParam changedInput =
        param(
            "replay-call",
            AgentToolNames.MCP_CALL,
            Map.of(
                "mode",
                "query",
                "connectionId",
                c.id(),
                "toolName",
                "lookup",
                "arguments",
                Map.of("q", "改变参数")));
    Mono<ToolResultBlock> changedCall = tool.callAsync(changedInput);
    Duration timeout = Duration.ofSeconds(10);
    assertThatThrownBy(() -> changedCall.block(timeout)).isInstanceOf(BusinessException.class);
  }

  @Test
  void grantRevokedDuringNativeInitializationPreventsActualToolDispatch() throws Exception {
    var c =
        connections.create(session, op(), "撤销竞态", "delayed", null, "bearer", "synthetic-mcp-only");
    connections.probe(session, c.id());
    String grant = McpBusinessFixtures.authorize(jdbc, owner, c.id(), "lookup");
    var lease = lease();
    var tool = mcpCall.toolkit(lease, ApprovalMode.DEFAULT, null).getTool(AgentToolNames.MCP_CALL);
    try (var client = HttpClient.newHttpClient()) {
      control(client, "arm");
      var future =
          CompletableFuture.supplyAsync(
              () ->
                  tool.callAsync(
                          param(
                              "revoke-in-initialize",
                              AgentToolNames.MCP_CALL,
                              Map.of(
                                  "mode",
                                  "query",
                                  "connectionId",
                                  c.id(),
                                  "toolName",
                                  "lookup",
                                  "arguments",
                                  Map.of("q", "不可外发"))))
                      .block(java.time.Duration.ofSeconds(20)));
      try {
        await("MCP 服务已进入受控初始化等待")
            .atMost(Duration.ofSeconds(10))
            .pollInterval(Duration.ofMillis(20))
            .untilAsserted(() -> assertThat(control(client, "initializing")).isEqualTo("1"));
        businessAccess.revoke(session, grant);
      } finally {
        control(client, "release");
      }
      assertThatThrownBy(future::join).hasRootCauseInstanceOf(BusinessException.class);
      assertThat(control(client, "calls")).isEqualTo("0");
    }
  }

  private RunLease lease() {
    String c = conversations.createConversation(session, op(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(c)
            .operationId(op())
            .goal("MCP test")
            .build());
    return tasks.claim().orElseThrow();
  }
}
