package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelArchiveCommand;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderCommand;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelectionCommand;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthPending;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthStates;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpOAuthTokens;
import com.donts.backend.agent.infrastructure.persistence.model.ModelCatalogCursorReceipt;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * 批次 3（V7）专项验收测试（Review Focus #2 &amp; #3）：
 * 验证 5 组模型/会话/OAuth 整合迁移的无损性、循环 DEFERRABLE 外键与孤儿配置版本兼容、
 * UUID 模型目录分页游标、会话模型选型 JSONB 区分未设置与显式 null、
 * {@code agent_model_calls} 两阶段绑定+预留与直连预留隔离，以及 MCP OAuth 单次原子消费与刷新互斥。
 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentModelAndOAuthConsolidationIT {
  private static final List<String> DROPPED_LEGACY_TABLES =
      List.of(
          "agent_model_configuration_versions",
          "agent_model_catalog_cursors",
          "agent_conversation_model_selections",
          "agent_model_request_bindings",
          "agent_model_reservations",
          "agent_mcp_oauth_states");

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired IdentityApi identity;
  @Autowired ModelProviders modelProviders;
  @Autowired ModelProfiles modelProfiles;
  @Autowired ModelProfileStore modelProfileStore;
  @Autowired TaskModelSelections taskModelSelections;
  @Autowired TaskModelSelectionStore taskModelSelectionStore;
  @Autowired ConversationStore conversationStore;
  @Autowired TaskStore taskStore;
  @Autowired TaskBudgetStore taskBudgetStore;
  @Autowired McpConnectionStore mcpConnectionStore;
  @Autowired McpOAuthStates mcpOAuthStates;
  @Autowired TransactionTemplate transactions;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> Base64.getEncoder().encodeToString(new byte[32]));
  }

  @Test
  void v7MigratesFiveTableGroupsLosslesslyRebuildsViewsAndDropsLegacyTables() throws Exception {
    for (String legacy : DROPPED_LEGACY_TABLES) {
      assertThat(jdbc.queryForObject("SELECT to_regclass('public." + legacy + "')", String.class))
          .as("旧表 %s 应在 V7 后移除", legacy)
          .isNull();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_model_profile_versions')", String.class))
        .isNotNull();
    assertThat(jdbc.queryForObject("SELECT to_regclass('public.agent_model_calls')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject("SELECT to_regclass('public.agent_model_providers')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_model_provider_versions')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.idx_agent_model_calls_task_settled_tokens')",
                String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_mcp_connections_oauth_state_hash_uidx')",
                String.class))
        .isNotNull();

    String migrationDb =
        "v7_parity_" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
    try (Connection admin =
            DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement stmt = admin.createStatement()) {
      stmt.execute("CREATE DATABASE " + migrationDb);
    }
    String migrationUrl =
        "jdbc:postgresql://"
            + POSTGRES.getHost()
            + ":"
            + POSTGRES.getMappedPort(5432)
            + "/"
            + migrationDb;

    Flyway v6Flyway =
        Flyway.configure()
            .dataSource(migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .target("6")
            .load();
    assertThat(v6Flyway.migrate().migrationsExecuted).isEqualTo(6);

    String owner = UUID.randomUUID().toString();
    String providerId = UUID.randomUUID().toString();
    String providerVersionId = UUID.randomUUID().toString();
    String profileId = UUID.randomUUID().toString();
    String linkedVersionId = UUID.randomUUID().toString();
    String orphanVersionId = UUID.randomUUID().toString();
    String liveCursorId = UUID.randomUUID().toString();
    String expiredCursorId = UUID.randomUUID().toString();
    String convSelected = UUID.randomUUID().toString();
    String convNullSelected = UUID.randomUUID().toString();
    String msgPaired = UUID.randomUUID().toString();
    String msgDirectOnly = UUID.randomUUID().toString();
    String opPaired = UUID.randomUUID().toString();
    String opDirectOnly = UUID.randomUUID().toString();
    String taskPaired = UUID.randomUUID().toString();
    String taskDirectOnly = UUID.randomUUID().toString();
    String runPaired = UUID.randomUUID().toString();
    String runDirectOnly = UUID.randomUUID().toString();
    String callPaired = UUID.randomUUID().toString();
    String callBindingOnly = UUID.randomUUID().toString();
    String callDirectOnly = UUID.randomUUID().toString();
    String mcpLiveConn = UUID.randomUUID().toString();
    String mcpExpiredConn = UUID.randomUUID().toString();
    String liveStateHash = "1".repeat(64);
    String expiredStateHash = "2".repeat(64);

    try (Connection conn =
            DriverManager.getConnection(
                migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement stmt = conn.createStatement()) {
      conn.setAutoCommit(false);
      stmt.execute(
          "INSERT INTO identity_accounts(id, username, password_hash) VALUES('"
              + owner
              + "', 'v7-owner', 'hash')");
      stmt.execute(
          "INSERT INTO agent_model_providers(id, owner_id, name, current_version_id, revision, archived) VALUES('"
              + providerId
              + "', '"
              + owner
              + "', 'ProviderV6', '"
              + providerVersionId
              + "', 1, false)");
      stmt.execute(
          "INSERT INTO agent_model_provider_versions(id, owner_id, provider_id, api_style, base_url, credential, credential_binding, use_proxy) VALUES('"
              + providerVersionId
              + "', '"
              + owner
              + "', '"
              + providerId
              + "', 'responses', 'https://api.example/v1', 'enc', '"
              + providerId
              + "', false)");
      stmt.execute(
          "INSERT INTO agent_model_configuration_versions(id, owner_id, revision, model_name, enabled, reasoning_summary, provider_version_id) VALUES('"
              + linkedVersionId
              + "', '"
              + owner
              + "', 1, 'gpt-5', true, true, '"
              + providerVersionId
              + "'), ('"
              + orphanVersionId
              + "', '"
              + owner
              + "', 2, 'gpt-legacy', false, false, '"
              + providerVersionId
              + "')");
      stmt.execute(
          "INSERT INTO agent_model_profiles(id, owner_id, revision, name, current_version_id, archived, provider_id) VALUES('"
              + profileId
              + "', '"
              + owner
              + "', 1, 'Primary', '"
              + linkedVersionId
              + "', false, '"
              + providerId
              + "')");
      stmt.execute(
          "INSERT INTO agent_model_profile_versions(profile_id, owner_id, profile_revision, version_id, options, supported_efforts, supports_vision) VALUES('"
              + profileId
              + "', '"
              + owner
              + "', 1, '"
              + linkedVersionId
              + "', '{\"maxOutputTokens\":4096}'::jsonb, '[\"low\",\"high\"]'::jsonb, true)");

      stmt.execute(
          "INSERT INTO agent_model_catalog_cursors(id, owner_id, revision, after_profile_id, expires_at) VALUES('"
              + liveCursorId
              + "', '"
              + owner
              + "', 7, '"
              + profileId
              + "', clock_timestamp() + interval '20 minutes'), ('"
              + expiredCursorId
              + "', '"
              + owner
              + "', 7, '"
              + profileId
              + "', clock_timestamp() - interval '5 minutes')");

      stmt.execute(
          "INSERT INTO agent_conversations(id, owner_id, operation_id, title) VALUES('"
              + convSelected
              + "', '"
              + owner
              + "', '"
              + UUID.randomUUID()
              + "', 'conv-1'), ('"
              + convNullSelected
              + "', '"
              + owner
              + "', '"
              + UUID.randomUUID()
              + "', 'conv-2')");
      stmt.execute(
          "INSERT INTO agent_conversation_model_selections(conversation_id, owner_id, revision, selection) VALUES('"
              + convSelected
              + "', '"
              + owner
              + "', 3, '{\"source\":\"personal\",\"profileId\":\""
              + profileId
              + "\"}'::jsonb), ('"
              + convNullSelected
              + "', '"
              + owner
              + "', 2, 'null'::jsonb)");

      stmt.execute(
          "INSERT INTO agent_conversation_messages(id, conversation_id, owner_id, operation_id, role, kind, content, action, request_fingerprint, created_at) VALUES('"
              + msgPaired
              + "', '"
              + convSelected
              + "', '"
              + owner
              + "', '"
              + opPaired
              + "', 'user', 'user_input', 'paired msg', 'new_task', repeat('a', 64), clock_timestamp() - interval '2 minutes'), ('"
              + msgDirectOnly
              + "', '"
              + convNullSelected
              + "', '"
              + owner
              + "', '"
              + opDirectOnly
              + "', 'user', 'user_input', 'direct msg', 'new_task', repeat('b', 64), clock_timestamp() - interval '2 minutes')");
      stmt.execute(
          "INSERT INTO agent_tasks(id, conversation_id, owner_id, operation_id, session_digest, goal, original_goal, model_id, model_version, status, trigger_message_id) VALUES('"
              + taskPaired
              + "', '"
              + convSelected
              + "', '"
              + owner
              + "', '"
              + opPaired
              + "', 'sess', 'g1', 'g1', 'm', 'v', 'running', '"
              + msgPaired
              + "'), ('"
              + taskDirectOnly
              + "', '"
              + convNullSelected
              + "', '"
              + owner
              + "', '"
              + opDirectOnly
              + "', 'sess', 'g2', 'g2', 'm', 'v', 'running', '"
              + msgDirectOnly
              + "')");
      stmt.execute(
          "UPDATE agent_conversation_messages SET linked_task_id='"
              + taskPaired
              + "' WHERE id='"
              + msgPaired
              + "'");
      stmt.execute(
          "UPDATE agent_conversation_messages SET linked_task_id='"
              + taskDirectOnly
              + "' WHERE id='"
              + msgDirectOnly
              + "'");
      stmt.execute(
          "INSERT INTO agent_runs(id, task_id, fencing, goal_revision, status, lease_until) VALUES('"
              + runPaired
              + "', '"
              + taskPaired
              + "', 1, 1, 'running', clock_timestamp() + interval '5 minutes'), ('"
              + runDirectOnly
              + "', '"
              + taskDirectOnly
              + "', 1, 1, 'running', clock_timestamp() + interval '5 minutes')");

      stmt.execute(
          "INSERT INTO agent_model_request_bindings(request_id, owner_id, task_id, run_id, selection_revision, binding, created_at) VALUES('"
              + callPaired
              + "', '"
              + owner
              + "', '"
              + taskPaired
              + "', '"
              + runPaired
              + "', 3, '{\"model\":{\"id\":\""
              + profileId
              + "\",\"name\":\"gpt-5\",\"version\":\""
              + linkedVersionId
              + "\"}}'::jsonb, clock_timestamp() - interval '1 minute'), ('"
              + callBindingOnly
              + "', '"
              + owner
              + "', '"
              + taskPaired
              + "', '"
              + runPaired
              + "', 3, '{\"model\":{\"id\":\""
              + profileId
              + "\",\"name\":\"gpt-5-unbound\"}}'::jsonb, clock_timestamp() - interval '30 seconds')");
      stmt.execute(
          "INSERT INTO agent_model_reservations(operation_id, owner_id, task_id, run_id, budget_epoch, reserved_output, charged_output, settled, input_tokens, cached_tokens) VALUES('"
              + callPaired
              + "', '"
              + owner
              + "', '"
              + taskPaired
              + "', '"
              + runPaired
              + "', 1, 1000, 120, true, 500, 200), ('"
              + callDirectOnly
              + "', '"
              + owner
              + "', '"
              + taskDirectOnly
              + "', '"
              + runDirectOnly
              + "', 1, 800, 88, true, 999, 50)");

      stmt.execute(
          "INSERT INTO agent_mcp_connections(id, owner_id, name, profile, fingerprint, endpoint, auth_mode) VALUES('"
              + mcpLiveConn
              + "', '"
              + owner
              + "', 'LiveOAuth', 'github', 'fp1', 'https://mcp.example/1', 'oauth'), ('"
              + mcpExpiredConn
              + "', '"
              + owner
              + "', 'ExpiredOAuth', 'github', 'fp2', 'https://mcp.example/2', 'oauth')");
      stmt.execute(
          "INSERT INTO agent_mcp_oauth_states(state_hash, owner_id, connection_id, session_digest, revision, issuer, token_endpoint, verifier_ciphertext, expires_at) VALUES('"
              + liveStateHash
              + "', '"
              + owner
              + "', '"
              + mcpLiveConn
              + "', 'sess1', 2, 'https://issuer.example', 'https://issuer.example/token', 'cipher1', clock_timestamp() + interval '10 minutes'), ('"
              + expiredStateHash
              + "', '"
              + owner
              + "', '"
              + mcpExpiredConn
              + "', 'sess2', 2, 'https://issuer.example', 'https://issuer.example/token', 'cipher2', clock_timestamp() - interval '10 minutes')");
      conn.commit();
    }

    Flyway v7Flyway =
        Flyway.configure()
            .dataSource(migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .target("7")
            .load();
    assertThat(v7Flyway.migrate().migrationsExecuted).isEqualTo(1);
    v7Flyway.validate();

    try (Connection conn =
            DriverManager.getConnection(
                migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement stmt = conn.createStatement()) {
      for (String legacy : DROPPED_LEGACY_TABLES) {
        try (ResultSet rs = stmt.executeQuery("SELECT to_regclass('public." + legacy + "')")) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isNull();
        }
      }

      // 1. 核验统一版本表同时保留了已挂接版本与孤儿历史配置版本
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT profile_id, profile_revision, configuration_revision, model_name, supports_vision "
                  + "FROM agent_model_profile_versions WHERE version_id='"
                  + linkedVersionId
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(profileId);
        assertThat(rs.getLong(2)).isEqualTo(1L);
        assertThat(rs.getLong(3)).isEqualTo(1L);
        assertThat(rs.getString(4)).isEqualTo("gpt-5");
        assertThat(rs.getBoolean(5)).isTrue();
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT profile_id, profile_revision, configuration_revision, model_name, options::text, supported_efforts::text "
                  + "FROM agent_model_profile_versions WHERE version_id='"
                  + orphanVersionId
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isNull();
        assertThat(rs.getObject(2)).isNull();
        assertThat(rs.getLong(3)).isEqualTo(2L);
        assertThat(rs.getString(4)).isEqualTo("gpt-legacy");
        assertThat(rs.getString(5)).isEqualTo("{}");
        assertThat(rs.getString(6)).isEqualTo("[]");
      }

      // 2. 核验游标仅迁移未过期项
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT operation_id, receipt::text FROM agent_idempotency_operations WHERE owner_id='"
                  + owner
                  + "' AND scope='model_catalog_cursor'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(liveCursorId);
        ModelCatalogCursorReceipt receipt =
            JsonUtils.fromJson(rs.getString(2), ModelCatalogCursorReceipt.class);
        assertThat(receipt.catalogRevision()).isEqualTo(7L);
        assertThat(receipt.afterProfileId()).isEqualTo(profileId);
        assertThat(receipt.expiresAt()).isAfter(Instant.now());
        assertThat(rs.next()).isFalse();
      }

      // 3. 核验会话模型选型：非空与显式 null 均保留且区分于未设置
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT model_selection_revision, jsonb_exists(attributes, 'modelSelection'), attributes->'modelSelection'->>'profileId' "
                  + "FROM agent_conversations WHERE id='"
                  + convSelected
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getLong(1)).isEqualTo(3L);
        assertThat(rs.getBoolean(2)).isTrue();
        assertThat(rs.getString(3)).isEqualTo(profileId);
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT model_selection_revision, jsonb_exists(attributes, 'modelSelection'), (attributes->'modelSelection')::text "
                  + "FROM agent_conversations WHERE id='"
                  + convNullSelected
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getLong(1)).isEqualTo(2L);
        assertThat(rs.getBoolean(2)).isTrue();
        assertThat(rs.getString(3)).isEqualTo("null");
      }

      // 4. 核验 agent_model_calls 合并三类记录及两个依赖视图语义不变
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT count(*) FROM agent_model_calls WHERE owner_id='" + owner + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getInt(1)).isEqualTo(3);
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT model_name, known_tokens FROM agent_workspace_model_requests WHERE owner_id='"
                  + owner
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo("gpt-5");
        assertThat(rs.getLong(2)).isEqualTo(620L);
        assertThat(rs.next()).isFalse();
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT message_id FROM agent_memory_reviews_waiting_for_model ORDER BY message_id")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(msgDirectOnly);
        assertThat(rs.next()).isFalse();
      }

      // 5. 核验 MCP OAuth 状态仅迁移未过期项，且已过期连接保持 NULL
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT oauth_state_hash, oauth_state->>'issuer', oauth_state->>'consumedAt' "
                  + "FROM agent_mcp_connections WHERE id='"
                  + mcpLiveConn
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(liveStateHash);
        assertThat(rs.getString(2)).isEqualTo("https://issuer.example");
        assertThat(rs.getString(3)).isNull();
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT oauth_state_hash, oauth_state FROM agent_mcp_connections WHERE id='"
                  + mcpExpiredConn
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isNull();
        assertThat(rs.getString(2)).isNull();
      }
    }
  }

  @Test
  void modelProfileLifecycleDeferredFkOrphanConfigAndUuidCursorPagination() throws Exception {
    String owner = newOwner();
    String otherOwner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);

    var provider =
        modelProviders.create(
            session,
            ModelProviderCommand.builder()
                .operationId(op())
                .baseRevision(0L)
                .name("OpenAI")
                .apiStyle("responses")
                .baseUrl("https://api.example.invalid/v1")
                .apiKey("synthetic-key")
                .useProxy(false)
                .build());

    var p1 =
        modelProfiles.create(
            owner,
            ModelProfileCommand.builder()
                .operationId(op())
                .baseRevision(0L)
                .providerId(provider.id())
                .name("Alpha")
                .modelName("gpt-5-mini")
                .enabled(true)
                .supportsVision(true)
                .build());
    var p2 =
        modelProfiles.create(
            owner,
            ModelProfileCommand.builder()
                .operationId(op())
                .baseRevision(0L)
                .providerId(provider.id())
                .name("Beta")
                .modelName("gpt-5")
                .enabled(true)
                .build());
    var p3 =
        modelProfiles.create(
            owner,
            ModelProfileCommand.builder()
                .operationId(op())
                .baseRevision(0L)
                .providerId(provider.id())
                .name("Gamma")
                .modelName("gpt-5-pro")
                .enabled(true)
                .build());

    // 更新与归档均应满足 DEFERRABLE INITIALLY DEFERRED 循环外键
    var updatedP1 =
        modelProfiles.update(
            owner,
            p1.id(),
            ModelProfileCommand.builder()
                .operationId(op())
                .baseRevision(p1.revision())
                .providerId(provider.id())
                .name("Alpha-v2")
                .modelName("gpt-5-mini-2")
                .enabled(true)
                .supportsVision(true)
                .build());
    assertThat(updatedP1.revision()).isEqualTo(2L);
    assertThat(modelProfileStore.configuration(owner, p1.configurationVersionId())).isPresent();
    assertThat(modelProfileStore.configuration(owner, updatedP1.configurationVersionId()))
        .isPresent();

    // 验证标准 UUID 游标分页、跨账号拒绝、过期拒绝与目录修订变更冲突
    var page1 = modelProfiles.list(owner, null, 1);
    assertThat(page1.items()).hasSize(1);
    assertThat(page1.nextCursor()).isNotNull();
    assertThat(UUID.fromString(page1.nextCursor())).isNotNull();

    var page2 = modelProfiles.list(owner, page1.nextCursor(), 1);
    assertThat(page2.items()).hasSize(1);
    assertThat(page2.items().getFirst().id()).isNotEqualTo(page1.items().getFirst().id());

    assertThatThrownBy(() -> modelProfiles.list(otherOwner, page1.nextCursor(), 1))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 游标过期后被拒
    jdbc.update(
        "UPDATE agent_idempotency_operations SET receipt = jsonb_set(receipt, '{expiresAt}', to_jsonb(clock_timestamp() - interval '1 minute')) "
            + "WHERE owner_id=? AND scope='model_catalog_cursor' AND operation_id=?",
        owner,
        page2.nextCursor());
    assertThatThrownBy(() -> modelProfiles.list(owner, page2.nextCursor(), 1))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 归档推进目录修订后，旧修订上的未过期游标触发 REVISION_CONFLICT
    long revBeforeArchive = modelProfiles.list(owner, null, 10).revision();
    modelProfiles.archive(
        owner, p3.id(), new ModelArchiveCommand(op(), p3.revision(), revBeforeArchive, null));
    assertThatThrownBy(() -> modelProfiles.list(owner, page1.nextCursor(), 1))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);

    // 验证孤儿配置版本（profile_id IS NULL, profile_revision IS NULL）可读
    String orphanVersionId = op();
    long nextConfigRev = modelProfileStore.nextConfigurationRevision(owner);
    String providerVersionId =
        modelProfileStore.provider(owner, provider.id()).orElseThrow().currentVersionId();
    jdbc.update(
        "INSERT INTO agent_model_profile_versions(version_id, owner_id, profile_id, profile_revision, configuration_revision, model_name, enabled, reasoning_summary, provider_version_id) "
            + "VALUES(?, ?, NULL, NULL, ?, 'legacy-model', true, false, ?)",
        orphanVersionId,
        owner,
        nextConfigRev,
        providerVersionId);
    assertThat(modelProfileStore.configuration(owner, orphanVersionId))
        .isPresent()
        .get()
        .extracting(cfg -> cfg.modelName())
        .isEqualTo("legacy-model");
    assertThat(p2.id()).isNotBlank();
  }

  @Test
  void conversationModelSelectionAttributesDistinguishUnsetFromNullAndEnforceOptimisticLock()
      throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProviders, modelProfiles, owner);

    var convUnset = conversationStore.createConversation(session, op(), null);
    assertThat(taskModelSelectionStore.current(owner, convUnset.id())).isEmpty();

    // 显式保存 null 选型：应与“未设置”区分，返回 Optional.of(rev=1, selection=null)
    transactions.executeWithoutResult(
        status ->
            taskModelSelectionStore.save(
                owner, convUnset.id(), new ConversationModelSelection(1L, null)));
    assertThat(taskModelSelectionStore.current(owner, convUnset.id()))
        .contains(new ConversationModelSelection(1L, null));

    // 新会话通过应用服务切换模型：版本号从 0 -> 1 -> 2，旧版本冲突，同 operationId 幂等
    var conv = conversationStore.createConversation(session, op(), null);
    var catalog = modelProfiles.list(owner, null, 10);
    var profile = catalog.items().getFirst();
    var selection =
        new ModelSelection(
            "personal",
            profile.id(),
            profile.configurationVersionId(),
            profile.revision(),
            catalog.revision());
    String changeOp = op();
    var changed1 =
        taskModelSelections.change(
            owner, conv.id(), new ModelSelectionCommand(changeOp, 0L, selection));
    assertThat(changed1.revision()).isEqualTo(1L);
    assertThat(
            taskModelSelections.change(
                owner, conv.id(), new ModelSelectionCommand(changeOp, 0L, selection)))
        .isEqualTo(changed1);
    assertThatThrownBy(
            () ->
                taskModelSelections.change(
                    owner, conv.id(), new ModelSelectionCommand(op(), 0L, selection)))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);
    var changed2 =
        taskModelSelections.change(
            owner, conv.id(), new ModelSelectionCommand(op(), 1L, selection));
    assertThat(changed2.revision()).isEqualTo(2L);
  }

  @Test
  void agentModelCallsTwoPhaseBindingReserveSettleAndDirectReserveOnlyIsolation() throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProviders, modelProfiles, owner);

    var conv = conversationStore.createConversation(session, op(), null);
    String opA = op();
    var msgA =
        conversationStore.appendMessage(
            ConversationMessageCommand.builder()
                .ownerId(owner)
                .conversationId(conv.id())
                .operationId(opA)
                .role(ConversationMessageRole.USER)
                .kind(ConversationMessageKind.USER_INPUT)
                .content("请帮我记住这段偏好")
                .action(ConversationMessageAction.NEW_TASK)
                .requestFingerprint("a".repeat(64))
                .build());
    var taskA =
        taskStore.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conv.id())
                .operationId(opA)
                .goal("two-phase call")
                .triggerMessageId(msgA.id())
                .build());
    conversationStore.linkMessageTask(owner, conv.id(), msgA.id(), taskA.id());
    RunLease leaseA = claimTask(taskA.id());

    // 未发生绑定+预留前，消息仍在 agent_memory_reviews_waiting_for_model 视图中等待
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_reviews_waiting_for_model WHERE message_id=?",
                Integer.class,
                msgA.id()))
        .isEqualTo(1);

    // 路径 A：beginRequest 两阶段写入 binding + reserveModel -> settleModel
    String reqA = op();
    var bound = taskModelSelections.beginRequest(leaseA, reqA);
    assertThat(bound.dispatchAllowed()).isTrue();
    assertThat(taskModelSelectionStore.binding(reqA)).isPresent();
    assertThat(taskModelSelections.beginRequest(leaseA, reqA).dispatchAllowed()).isFalse();

    taskBudgetStore.settleModel(leaseA, reqA, 800, 150, 300);
    // 幂等重放一致参数通过，不一致抛 OPERATION_CONFLICT
    taskBudgetStore.settleModel(leaseA, reqA, 800, 150, 300);
    assertThatThrownBy(() -> taskBudgetStore.settleModel(leaseA, reqA, 801, 150, 300))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    // 核验两个依赖视图与 usedSelection
    List<Map<String, Object>> workspaceRows =
        jdbc.queryForList(
            "SELECT model_name, known_tokens FROM agent_workspace_model_requests WHERE owner_id=?",
            owner);
    assertThat(workspaceRows).hasSize(1);
    assertThat(((Number) workspaceRows.getFirst().get("known_tokens")).longValue()).isEqualTo(950L);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_reviews_waiting_for_model WHERE message_id=?",
                Integer.class,
                msgA.id()))
        .isZero();
    assertThat(taskModelSelectionStore.usedSelection(owner, conv.id(), taskA.id(), msgA.id()))
        .isPresent();

    // 路径 B：在同一运行上直接 reserveModel（无 insertBinding）-> 结算成功但不得污染 binding 与视图
    String reqDirect = op();
    taskBudgetStore.reserveModel(leaseA, reqDirect, 200);
    taskBudgetStore.reserveModel(leaseA, reqDirect, 200);
    assertThatThrownBy(() -> taskBudgetStore.reserveModel(leaseA, reqDirect, 201))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);
    assertThat(taskModelSelectionStore.binding(reqDirect)).isEmpty();
    taskBudgetStore.settleModel(leaseA, reqDirect, 400, 60, 100);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_workspace_model_requests WHERE owner_id=?",
                Integer.class,
                owner))
        .isEqualTo(1);
    var cacheUsage = taskBudgetStore.promptCacheUsage(owner, conv.id());
    assertThat(cacheUsage).isNotNull();
    assertThat(cacheUsage.settledRequests()).isEqualTo(2);
    assertThat(cacheUsage.inputTokens()).isEqualTo(1200L);
    assertThat(cacheUsage.cachedTokens()).isEqualTo(400L);

    taskStore.finish(leaseA, null, null);

    // 另一任务仅执行 direct reserveModel：不应消除 agent_memory_reviews_waiting_for_model
    String opB = op();
    var msgB =
        conversationStore.appendMessage(
            ConversationMessageCommand.builder()
                .ownerId(owner)
                .conversationId(conv.id())
                .operationId(opB)
                .role(ConversationMessageRole.USER)
                .kind(ConversationMessageKind.USER_INPUT)
                .content("等待直连模型之外的正式绑定")
                .action(ConversationMessageAction.NEW_TASK)
                .requestFingerprint("b".repeat(64))
                .build());
    var taskB =
        taskStore.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conv.id())
                .operationId(opB)
                .goal("direct-only waiting check")
                .triggerMessageId(msgB.id())
                .build());
    conversationStore.linkMessageTask(owner, conv.id(), msgB.id(), taskB.id());
    RunLease leaseB = claimTask(taskB.id());
    taskBudgetStore.reserveModel(leaseB, op(), 128);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_reviews_waiting_for_model WHERE message_id=?",
                Integer.class,
                msgB.id()))
        .isEqualTo(1);
    taskStore.finish(leaseB, null, null);
  }

  @Test
  void mcpOAuthInlineStateAtomicSingleConsumeAndRefreshMutualExclusion() throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    var conn = mcpConnectionStore.create(session, op(), "GitHub", "github", null, "oauth", null);

    String stateHash = "e".repeat(64);
    McpOAuthPending attempt =
        McpOAuthPending.builder()
            .stateHash(stateHash)
            .ownerId(owner)
            .connectionId(conn.id())
            .sessionDigest(session.digest())
            .revision(2L)
            .issuer("https://github.com/login/oauth")
            .tokenEndpoint("https://github.com/login/oauth/access_token")
            .verifierCiphertext("pkce-cipher")
            .expiresAt(Instant.now().plusSeconds(120))
            .build();
    mcpOAuthStates.save(attempt);
    assertThat(mcpConnectionStore.list(owner).getFirst().authorizationStatus())
        .isEqualTo("pending");

    // 并发双线程抢占消费同一 stateHash：严格仅 1 次成功
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch go = new CountDownLatch(1);
    ExecutorService pool = Executors.newFixedThreadPool(2);
    try {
      Future<McpOAuthPending> f1 =
          pool.submit(
              () -> {
                ready.countDown();
                go.await();
                return mcpOAuthStates.consume(stateHash);
              });
      Future<McpOAuthPending> f2 =
          pool.submit(
              () -> {
                ready.countDown();
                go.await();
                return mcpOAuthStates.consume(stateHash);
              });
      ready.await();
      go.countDown();
      McpOAuthPending r1 = f1.get();
      McpOAuthPending r2 = f2.get();
      List<McpOAuthPending> nonNull =
          java.util.stream.Stream.of(r1, r2).filter(java.util.Objects::nonNull).toList();
      assertThat(nonNull).hasSize(1);
      assertThat(nonNull.getFirst().verifierCiphertext()).isEqualTo("pkce-cipher");
      assertThat(nonNull.getFirst().connectionId()).isEqualTo(conn.id());
    } finally {
      pool.shutdownNow();
    }

    // 完成首次授权并写入已过期的 access token + refresh token
    mcpOAuthStates.complete(
        attempt, new McpOAuthTokens("expired-access", "refresh-v1", Instant.now().minusSeconds(5)));
    var afterComplete = mcpOAuthStates.connection(owner, conn.id());

    // 启动二次重授权：未过期 state 存在期间（无论消费前或消费后释放前），claimRefresh 必须被阻断
    McpOAuthPending reauth =
        McpOAuthPending.builder()
            .stateHash("f".repeat(64))
            .ownerId(owner)
            .connectionId(conn.id())
            .sessionDigest(session.digest())
            .revision(afterComplete.revision() + 1)
            .issuer("https://github.com/login/oauth")
            .tokenEndpoint("https://github.com/login/oauth/access_token")
            .verifierCiphertext("pkce-cipher-2")
            .expiresAt(Instant.now().plusSeconds(120))
            .build();
    mcpOAuthStates.save(reauth);
    var duringReauth = mcpOAuthStates.connection(owner, conn.id());
    assertThat(mcpOAuthStates.claimRefresh(duringReauth, op())).isFalse();
    assertThat(mcpOAuthStates.consume(reauth.stateHash())).isNotNull();
    assertThat(mcpOAuthStates.claimRefresh(duringReauth, op())).isFalse();

    // release 清理内联 state 后，claimRefresh 严格互斥
    mcpOAuthStates.release(reauth);
    String nonce1 = op();
    assertThat(mcpOAuthStates.claimRefresh(duringReauth, nonce1)).isTrue();
    assertThat(mcpOAuthStates.claimRefresh(duringReauth, op())).isFalse();
    mcpOAuthStates.completeRefresh(
        duringReauth,
        nonce1,
        new McpOAuthTokens("fresh-access", "refresh-v2", Instant.now().plusSeconds(3600)));
    var refreshed = mcpOAuthStates.connection(owner, conn.id());
    assertThat(refreshed.credential()).isEqualTo("fresh-access");
    assertThat(refreshed.refreshCredential()).isEqualTo("refresh-v2");
    assertThat(refreshed.revision()).isEqualTo(duringReauth.revision() + 1);
  }

  private RunLease claimTask(String taskId) {
    for (int i = 0; i < 10; i++) {
      var claimed = taskStore.claim();
      if (claimed.isPresent() && claimed.get().taskId().equals(taskId)) {
        return claimed.get();
      }
    }
    throw new IllegalStateException("Expected to claim task " + taskId);
  }

  private String newOwner() {
    String username = "v7_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    return identity.initialize(username, "integration-only-password-2026").id();
  }

  private static String op() {
    return UUID.randomUUID().toString();
  }
}
