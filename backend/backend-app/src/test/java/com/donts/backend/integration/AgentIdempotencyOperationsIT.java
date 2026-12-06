package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.ApprovalSettingsView;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalSettingsStore;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderCommand;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelectionReceipt;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceReceipt;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceSettingsView;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceSettingsStore;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsReceipt;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsValues;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.infrastructure.persistence.idempotency.AgentIdempotencyMaintenance;
import com.donts.backend.agent.infrastructure.persistence.idempotency.AgentIdempotencyMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * 批次 1（V5）专项验收测试（Review Focus #1）：
 * 验证 9 张旧幂等表无损迁移与孤儿过滤、跨 {@code model_profile}/{@code model_provider} 冲突保护、
 * {@code approval_action} 的 {@code receipt->>'proposalId'} 联查、各 scope/scope_key 隔离，
 * 以及 {@link AgentIdempotencyMaintenance#pruneExpired()} 的分作用域 TTL 边界。
 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentIdempotencyOperationsIT {
  private static final List<String> DROPPED_LEGACY_TABLES =
      List.of(
          "agent_operations",
          "agent_approval_settings_operations",
          "agent_conversation_model_operations",
          "agent_embedding_operations",
          "agent_execution_settings_operations",
          "agent_memory_operations",
          "agent_model_profile_operations",
          "agent_model_provider_operations",
          "agent_tool_service_operations");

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
  @Autowired ApprovalStore approvalStore;
  @Autowired ApprovalSettingsStore approvalSettingsStore;
  @Autowired ExecutionPolicyStore executionPolicyStore;
  @Autowired EmbeddingSettingsStore embeddingSettingsStore;
  @Autowired TaskModelSelectionStore taskModelSelectionStore;
  @Autowired ToolServiceSettingsStore toolServiceSettingsStore;
  @Autowired ConversationStore conversationStore;
  @Autowired AgentIdempotencyMaintenance idempotencyMaintenance;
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
  void v5MigratesAllNineLegacyTablesLosslesslyFiltersOrphansAndDropsOldTables() throws Exception {
    // 1. 当前应用库已升级至 V5：确认 9 张旧表全部移除且新表存在。
    for (String legacyTable : DROPPED_LEGACY_TABLES) {
      assertThat(
              jdbc.queryForObject("SELECT to_regclass('public." + legacyTable + "')", String.class))
          .as("旧表 %s 应在 V5 后移除", legacyTable)
          .isNull();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_idempotency_operations')", String.class))
        .isNotNull();

    // 2. 在同容器独立空库执行 V1..V4 -> 写入 9 张旧表全量夹具 + 1 条孤儿记录 -> 升级至 V5 校验无损迁移。
    String migrationDb =
        "v5_parity_" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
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

    Flyway v4Flyway =
        Flyway.configure()
            .dataSource(migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .target("4")
            .load();
    assertThat(v4Flyway.migrate().migrationsExecuted).isEqualTo(4);

    String owner = UUID.randomUUID().toString();
    String orphanOwner = UUID.randomUUID().toString();
    String conversationId = UUID.randomUUID().toString();
    String taskId = UUID.randomUUID().toString();
    String runId = UUID.randomUUID().toString();
    String proposalId = UUID.randomUUID().toString();
    String opApproval = UUID.randomUUID().toString();
    String opApprovalSettings = UUID.randomUUID().toString();
    String opOrphanApprovalSettings = UUID.randomUUID().toString();
    String opConvModel = UUID.randomUUID().toString();
    String opEmbedding = UUID.randomUUID().toString();
    String opExecution = UUID.randomUUID().toString();
    String opMemory = UUID.randomUUID().toString();
    String opModelProfile = UUID.randomUUID().toString();
    String opModelProvider = UUID.randomUUID().toString();
    String opToolService = UUID.randomUUID().toString();

    try (Connection conn =
            DriverManager.getConnection(
                migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement stmt = conn.createStatement()) {
      stmt.execute(
          "INSERT INTO identity_accounts(id, username, password_hash) VALUES('"
              + owner
              + "', 'v5-owner', 'hash')");
      stmt.execute(
          "INSERT INTO agent_conversations(id, owner_id, operation_id, title) VALUES('"
              + conversationId
              + "', '"
              + owner
              + "', '"
              + UUID.randomUUID()
              + "', 'v5-conv')");
      stmt.execute(
          "INSERT INTO agent_tasks(id, conversation_id, owner_id, operation_id, session_digest, goal, status, model_id, model_version, original_goal) VALUES('"
              + taskId
              + "', '"
              + conversationId
              + "', '"
              + owner
              + "', '"
              + UUID.randomUUID()
              + "', 'sess-digest', 'goal', 'waiting_confirmation', 'm1', 'v1', 'goal')");
      stmt.execute(
          "INSERT INTO agent_runs(id, task_id, fencing, status, lease_until) VALUES('"
              + runId
              + "', '"
              + taskId
              + "', 1, 'running', clock_timestamp() + interval '5 minutes')");
      stmt.execute(
          "INSERT INTO agent_proposals(id, task_id, owner_id, run_id, goal_revision, call_id, kind, target_id, base_revision, summary, digest, status, body) VALUES('"
              + proposalId
              + "', '"
              + taskId
              + "', '"
              + owner
              + "', '"
              + runId
              + "', 1, 'call-1', 'document_create', '"
              + proposalId
              + "', 0, 'summary', 'abc123digest', 'pending', '{}')");
      stmt.execute(
          "INSERT INTO agent_tool_service_settings(owner_id, provider, revision) VALUES('"
              + owner
              + "', 'tavily', 1)");

      stmt.execute(
          "INSERT INTO agent_operations(owner_id, operation_id, proposal_id, action, digest, created_at) VALUES('"
              + owner
              + "', '"
              + opApproval
              + "', '"
              + proposalId
              + "', 'confirm', 'abc123digest', '2026-01-15T10:00:00Z')");
      stmt.execute(
          "INSERT INTO agent_approval_settings_operations(owner_id, operation_id, request_fingerprint, receipt, created_at) VALUES('"
              + owner
              + "', '"
              + opApprovalSettings
              + "', 'fp-approval-settings', '{\"defaultMode\":\"default\",\"revision\":1}'::jsonb, '2026-02-01T00:00:00Z')");
      stmt.execute(
          "INSERT INTO agent_approval_settings_operations(owner_id, operation_id, request_fingerprint, receipt, created_at) VALUES('"
              + orphanOwner
              + "', '"
              + opOrphanApprovalSettings
              + "', 'fp-orphan', '{\"orphan\":true}'::jsonb, '2026-02-01T00:00:00Z')");
      stmt.execute(
          "INSERT INTO agent_conversation_model_operations(conversation_id, owner_id, operation_id, receipt) VALUES('"
              + conversationId
              + "', '"
              + owner
              + "', '"
              + opConvModel
              + "', '{\"fingerprint\":\"conv-fp\"}'::jsonb)");
      stmt.execute(
          "INSERT INTO agent_embedding_operations(owner_id, operation_id, fingerprint, receipt, created_at) VALUES('"
              + owner
              + "', '"
              + opEmbedding
              + "', 'fp-embed', '{\"enabled\":true}'::jsonb, '2026-02-02T00:00:00Z')");
      stmt.execute(
          "INSERT INTO agent_execution_settings_operations(owner_id, operation_id, receipt) VALUES('"
              + owner
              + "', '"
              + opExecution
              + "', '{\"revision\":1}'::jsonb)");
      stmt.execute(
          "INSERT INTO agent_memory_operations(owner_id, operation_id, fingerprint, result, created_at) VALUES('"
              + owner
              + "', '"
              + opMemory
              + "', 'fp-memory', '{\"id\":\"mem-1\",\"content\":\"concise\"}'::jsonb, '2026-02-03T00:00:00Z')");
      stmt.execute(
          "INSERT INTO agent_model_profile_operations(owner_id, operation_id, receipt) VALUES('"
              + owner
              + "', '"
              + opModelProfile
              + "', '{\"requestHash\":\"hash-profile\"}'::jsonb)");
      stmt.execute(
          "INSERT INTO agent_model_provider_operations(owner_id, operation_id, request_hash, receipt) VALUES('"
              + owner
              + "', '"
              + opModelProvider
              + "', 'hash-provider', '{\"id\":\"prov-1\"}'::jsonb)");
      stmt.execute(
          "INSERT INTO agent_tool_service_operations(owner_id, provider, operation_id, receipt, created_at) VALUES('"
              + owner
              + "', 'tavily', '"
              + opToolService
              + "', '{\"provider\":\"tavily\"}'::jsonb, '2026-02-04T00:00:00Z')");
    }

    Flyway v5Flyway =
        Flyway.configure()
            .dataSource(migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .target("5")
            .load();
    assertThat(v5Flyway.migrate().migrationsExecuted).isEqualTo(1);
    v5Flyway.validate();

    try (Connection conn =
            DriverManager.getConnection(
                migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement stmt = conn.createStatement()) {
      for (String legacyTable : DROPPED_LEGACY_TABLES) {
        try (ResultSet rs = stmt.executeQuery("SELECT to_regclass('public." + legacyTable + "')")) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isNull();
        }
      }

      Map<String, String> migratedByScope = new LinkedHashMap<>();
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT scope, scope_key, operation_id, coalesce(fingerprint, ''), receipt::text "
                  + "FROM agent_idempotency_operations ORDER BY scope")) {
        while (rs.next()) {
          String key = rs.getString(1);
          migratedByScope.put(
              key,
              rs.getString(2)
                  + "|"
                  + rs.getString(3)
                  + "|"
                  + rs.getString(4)
                  + "|"
                  + rs.getString(5));
        }
      }
      assertThat(migratedByScope).hasSize(9);
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_APPROVAL_ACTION))
          .startsWith("|" + opApproval + "|confirm:abc123digest|")
          .contains(proposalId);
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_APPROVAL_SETTINGS))
          .startsWith("|" + opApprovalSettings + "|fp-approval-settings|");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_CONVERSATION_MODEL))
          .startsWith(conversationId + "|" + opConvModel + "||");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_EMBEDDING_SETTINGS))
          .startsWith("|" + opEmbedding + "|fp-embed|");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_EXECUTION_SETTINGS))
          .startsWith("|" + opExecution + "||");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_MEMORY))
          .startsWith("|" + opMemory + "|fp-memory|")
          .contains("mem-1");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_MODEL_PROFILE))
          .startsWith("|" + opModelProfile + "||");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_MODEL_PROVIDER))
          .startsWith("|" + opModelProvider + "|hash-provider|");
      assertThat(migratedByScope.get(AgentIdempotencyMapper.SCOPE_TOOL_SERVICE))
          .startsWith("tavily|" + opToolService + "||");

      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT count(*) FROM agent_idempotency_operations WHERE owner_id='"
                  + orphanOwner
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getInt(1)).isZero();
      }
    }
  }

  @Test
  void crossScopeModelProfileAndProviderOperationIdCollisionsAreRejected() throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);

    String sharedOpProviderFirst = UUID.randomUUID().toString();
    ModelProviderCommand providerCmd =
        ModelProviderCommand.builder()
            .operationId(sharedOpProviderFirst)
            .baseRevision(0L)
            .name("Primary Provider")
            .apiStyle("responses")
            .baseUrl("https://provider.example.invalid/v1")
            .apiKey("synthetic-key-alpha")
            .useProxy(false)
            .build();
    var createdProvider = modelProviders.create(session, providerCmd);
    // 同 scope 同参数重放必须幂等成功
    assertThat(modelProviders.create(session, providerCmd)).isEqualTo(createdProvider);

    // 同一 operationId 跨作用域复用于 model_profile 必须报 OPERATION_CONFLICT
    ModelProfileCommand collidingProfileCmd =
        ModelProfileCommand.builder()
            .operationId(sharedOpProviderFirst)
            .baseRevision(0L)
            .providerId(createdProvider.id())
            .name("Colliding Profile")
            .modelName("gpt-5")
            .enabled(true)
            .build();
    assertThatThrownBy(() -> modelProfiles.create(owner, collidingProfileCmd))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    // 反向：先写 model_profile，再用同一 operationId 调 model_provider 也必须报 OPERATION_CONFLICT
    String sharedOpProfileFirst = UUID.randomUUID().toString();
    ModelProfileCommand profileCmd =
        ModelProfileCommand.builder()
            .operationId(sharedOpProfileFirst)
            .baseRevision(0L)
            .providerId(createdProvider.id())
            .name("Primary Profile")
            .modelName("gpt-5")
            .enabled(true)
            .build();
    var createdProfile = modelProfiles.create(owner, profileCmd);
    assertThat(modelProfiles.create(owner, profileCmd)).isEqualTo(createdProfile);

    ModelProviderCommand collidingProviderCmd =
        ModelProviderCommand.builder()
            .operationId(sharedOpProfileFirst)
            .baseRevision(0L)
            .name("Colliding Provider")
            .apiStyle("responses")
            .baseUrl("https://other.example.invalid/v1")
            .apiKey("synthetic-key-beta")
            .useProxy(false)
            .build();
    assertThatThrownBy(() -> modelProviders.create(session, collidingProviderCmd))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    // 数据库层部分唯一索引同样兜底拦截跨 scope 重复插入
    assertThatThrownBy(
            () ->
                jdbc.update(
                    "INSERT INTO agent_idempotency_operations(owner_id, scope, scope_key, operation_id, receipt) VALUES(?, 'model_profile', '', ?, '{}'::jsonb)",
                    owner,
                    sharedOpProviderFirst))
        .isInstanceOf(DataIntegrityViolationException.class);
  }

  @Test
  void approvalActionJoinsProposalViaReceiptJsonAndEnforcesConflictChecks() {
    String owner = newOwner();
    String otherOwner = newOwner();
    String conversationId = UUID.randomUUID().toString();
    String taskId = UUID.randomUUID().toString();
    String runId = UUID.randomUUID().toString();
    String proposalId = UUID.randomUUID().toString();
    String digest = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    jdbc.update(
        "INSERT INTO agent_conversations(id, owner_id, operation_id, title) VALUES(?, ?, ?, 'approval-conv')",
        conversationId,
        owner,
        UUID.randomUUID().toString());
    jdbc.update(
        "INSERT INTO agent_tasks(id, conversation_id, owner_id, operation_id, session_digest, goal, status, model_id, model_version, original_goal) VALUES(?, ?, ?, ?, 'sess', 'goal', 'waiting_confirmation', 'm', 'v', 'goal')",
        taskId,
        conversationId,
        owner,
        UUID.randomUUID().toString());
    jdbc.update(
        "INSERT INTO agent_runs(id, task_id, fencing, status, lease_until) VALUES(?, ?, 1, 'running', clock_timestamp() + interval '5 minutes')",
        runId,
        taskId);
    jdbc.update(
        "INSERT INTO agent_proposals(id, task_id, owner_id, run_id, goal_revision, call_id, kind, target_id, base_revision, summary, digest, status, body) VALUES(?, ?, ?, ?, 1, 'call-approval', 'document_create', ?, 0, '创建文档', ?, 'pending', '{}')",
        proposalId,
        taskId,
        owner,
        runId,
        proposalId,
        digest);

    String opId = UUID.randomUUID().toString();
    approvalStore.recordOperation(owner, opId, proposalId, ApprovalAction.CONFIRM, digest);

    ProposalSummary loaded = approvalStore.operation(owner, opId);
    assertThat(loaded.id()).isEqualTo(proposalId);
    assertThat(loaded.summary()).isEqualTo("创建文档");

    assertThat(approvalStore.checkOperation(owner, opId, proposalId, "confirm:" + digest))
        .isPresent()
        .get()
        .extracting(ProposalSummary::id)
        .isEqualTo(proposalId);

    assertThatThrownBy(
            () ->
                approvalStore.checkOperation(
                    owner, opId, UUID.randomUUID().toString(), "confirm:" + digest))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    assertThatThrownBy(
            () -> approvalStore.checkOperation(owner, opId, proposalId, "reject:" + digest))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    assertThatThrownBy(() -> approvalStore.operation(otherOwner, opId))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);
  }

  @Test
  void scopeKeyIsolatesConversationModelAndToolServiceAndAllSettingsScopesPersist()
      throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    String sharedOp = UUID.randomUUID().toString();

    // 1. approval_settings
    ApprovalSettingsView approvalView = new ApprovalSettingsView("default", 1L, Instant.now());
    approvalSettingsStore.recordOperation(owner, sharedOp, "fp-1", approvalView);
    assertThat(approvalSettingsStore.findOperation(owner, sharedOp, "fp-1"))
        .isPresent()
        .get()
        .extracting(ApprovalSettingsView::defaultMode)
        .isEqualTo("default");

    // 2. execution_settings（与 approval_settings 共用同一 operationId，按 scope 隔离）
    ExecutionSettingsValues defaults = ExecutionSettingsValues.defaults();
    ExecutionSettingsReceipt execReceipt =
        new ExecutionSettingsReceipt(
            "fp-exec", new ExecutionSettingsView(1L, defaults, defaults, defaults, List.of()));
    executionPolicyStore.record(owner, sharedOp, execReceipt);
    assertThat(executionPolicyStore.operation(owner, sharedOp)).contains(execReceipt);

    // 3. embedding_settings
    embeddingSettingsStore.recordOperation(owner, sharedOp, "fp-emb", "{\"enabled\":true}");
    assertThat(embeddingSettingsStore.operationReceipt(owner, sharedOp, "fp-emb"))
        .contains("{\"enabled\": true}");
    assertThat(embeddingSettingsStore.operationUsed(owner, sharedOp)).isTrue();

    // 4. tool_service：同一 operationId 在 tavily 与 e2b 两个 provider（scope_key）下互不冲突
    ToolServiceSettingsView tavilyView =
        ToolServiceSettingsView.builder()
            .provider("tavily")
            .revision(1L)
            .enabled(true)
            .credentialConfigured(true)
            .templateId(null)
            .credentialStorageReady(true)
            .available(true)
            .allowInternet(false)
            .endpointUrl(null)
            .build();
    ToolServiceSettingsView e2bView =
        ToolServiceSettingsView.builder()
            .provider("e2b")
            .revision(1L)
            .enabled(true)
            .credentialConfigured(true)
            .templateId("tpl-1")
            .credentialStorageReady(true)
            .available(true)
            .allowInternet(false)
            .endpointUrl(null)
            .build();
    ToolServiceReceipt tavilyReceipt = new ToolServiceReceipt("fp-tavily", tavilyView);
    ToolServiceReceipt e2bReceipt = new ToolServiceReceipt("fp-e2b", e2bView);
    toolServiceSettingsStore.record(owner, ToolServiceProvider.TAVILY, sharedOp, tavilyReceipt);
    toolServiceSettingsStore.record(owner, ToolServiceProvider.E2B, sharedOp, e2bReceipt);
    assertThat(toolServiceSettingsStore.operation(owner, ToolServiceProvider.TAVILY, sharedOp))
        .contains(tavilyReceipt);
    assertThat(toolServiceSettingsStore.operation(owner, ToolServiceProvider.E2B, sharedOp))
        .contains(e2bReceipt);

    // 5. conversation_model：同一 operationId 在两个不同会话（scope_key）下互不冲突
    String convA =
        conversationStore.createConversation(session, UUID.randomUUID().toString(), null).id();
    String convB =
        conversationStore.createConversation(session, UUID.randomUUID().toString(), null).id();
    ModelSelection selA = new ModelSelection("personal", "p-a", "v-a", 1L, 1L);
    ModelSelection selB = new ModelSelection("personal", "p-b", "v-b", 1L, 1L);
    ModelSelectionReceipt recA =
        new ModelSelectionReceipt("fp-a", new ConversationModelSelection(1L, selA));
    ModelSelectionReceipt recB =
        new ModelSelectionReceipt("fp-b", new ConversationModelSelection(1L, selB));
    taskModelSelectionStore.record(owner, convA, sharedOp, recA);
    taskModelSelectionStore.record(owner, convB, sharedOp, recB);
    assertThat(taskModelSelectionStore.operation(owner, convA, sharedOp)).contains(recA);
    assertThat(taskModelSelectionStore.operation(owner, convB, sharedOp)).contains(recB);
  }

  @Test
  void pruneExpiredRespectsPerScopeTtlAndExemptsApprovalAction() {
    String owner = newOwner();
    // 清理本测试之外的残留行，避免干扰精确删除计数断言
    jdbc.update("DELETE FROM agent_idempotency_operations");

    String keepApproval365d = UUID.randomUUID().toString();
    String keepMemory100d = UUID.randomUUID().toString();
    String pruneMemory121d = UUID.randomUUID().toString();
    String keepCursor23h = UUID.randomUUID().toString();
    String pruneCursor25h = UUID.randomUUID().toString();
    String keepEmbedding29d = UUID.randomUUID().toString();
    String pruneEmbedding31d = UUID.randomUUID().toString();
    String pruneExecution31d = UUID.randomUUID().toString();
    String pruneApprovalSettings31d = UUID.randomUUID().toString();
    String pruneConvModel31d = UUID.randomUUID().toString();
    String pruneModelProfile31d = UUID.randomUUID().toString();
    String pruneModelProvider31d = UUID.randomUUID().toString();
    String pruneToolService31d = UUID.randomUUID().toString();
    String pruneStreamBatch31d = UUID.randomUUID().toString();

    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_APPROVAL_ACTION, "", keepApproval365d, "365 days");
    insertRow(owner, AgentIdempotencyMapper.SCOPE_MEMORY, "", keepMemory100d, "100 days");
    insertRow(owner, AgentIdempotencyMapper.SCOPE_MEMORY, "", pruneMemory121d, "121 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_MODEL_CATALOG_CURSOR, "", keepCursor23h, "23 hours");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_MODEL_CATALOG_CURSOR, "", pruneCursor25h, "25 hours");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_EMBEDDING_SETTINGS, "", keepEmbedding29d, "29 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_EMBEDDING_SETTINGS, "", pruneEmbedding31d, "31 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_EXECUTION_SETTINGS, "", pruneExecution31d, "31 days");
    insertRow(
        owner,
        AgentIdempotencyMapper.SCOPE_APPROVAL_SETTINGS,
        "",
        pruneApprovalSettings31d,
        "31 days");
    insertRow(
        owner,
        AgentIdempotencyMapper.SCOPE_CONVERSATION_MODEL,
        "conv-1",
        pruneConvModel31d,
        "31 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_MODEL_PROFILE, "", pruneModelProfile31d, "31 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_MODEL_PROVIDER, "", pruneModelProvider31d, "31 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_TOOL_SERVICE, "tavily", pruneToolService31d, "31 days");
    insertRow(
        owner, AgentIdempotencyMapper.SCOPE_STREAM_BATCH, "run-1", pruneStreamBatch31d, "31 days");

    int pruned = idempotencyMaintenance.pruneExpired();
    assertThat(pruned).isEqualTo(10);

    List<String> remaining =
        jdbc.queryForList(
            "SELECT operation_id FROM agent_idempotency_operations ORDER BY operation_id",
            String.class);
    assertThat(remaining)
        .containsExactlyInAnyOrder(
            keepApproval365d, keepMemory100d, keepCursor23h, keepEmbedding29d);
  }

  private void insertRow(
      String owner, String scope, String scopeKey, String operationId, String ageInterval) {
    jdbc.update(
        "INSERT INTO agent_idempotency_operations(owner_id, scope, scope_key, operation_id, receipt, created_at) "
            + "VALUES(?, ?, ?, ?, '{}'::jsonb, clock_timestamp() - CAST(? AS interval))",
        owner,
        scope,
        scopeKey,
        operationId,
        ageInterval);
  }

  private String newOwner() {
    String username = "idem_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    return identity.initialize(username, "integration-only-password-2026").id();
  }
}
