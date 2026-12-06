package com.donts.backend.app.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * 独立 PostgreSQL Testcontainers 验收测试（Review Focus #5）：
 * 验证新 {@code V1__initial_schema.sql} 空库迁移、生产原子切库脚本 {@code prod_cutover_v3_harness.sql}
 * 的数据保留/清理/Gemini 思考开关翻转、精确 Flyway checksum 对齐，以及新旧库逐表逐列逐约束逐索引一致性。
 */
@Testcontainers
class ProdCutoverParityIT {
  private static final Set<String> DROPPED_TABLES =
      Set.of(
          "agent_document_candidates",
          "agent_document_candidate_versions",
          "agent_document_candidate_calls",
          "agent_document_candidate_decisions",
          "agent_document_repair_usage",
          "agent_document_artifacts",
          "agent_document_artifact_bindings",
          "agent_document_artifact_usage",
          "agent_model_references",
          "agent_model_tool_calls",
          "agent_tavily_research",
          "agent_tool_asks",
          "agent_correction_observations",
          "agent_correction_progress");

  private static final Set<String> CRITICAL_RETAINED_AGENT_TABLES =
      Set.of(
          "agent_model_catalogs",
          "agent_model_catalog_cursors",
          "agent_model_configuration_versions",
          "agent_model_providers",
          "agent_model_provider_versions",
          "agent_model_provider_operations",
          "agent_model_profiles",
          "agent_model_profile_versions",
          "agent_execution_results",
          "agent_memories",
          "agent_memory_operations",
          "agent_memory_settings",
          "agent_memory_review_backfill",
          "agent_skills",
          "agent_skill_preferences",
          "agent_mcp_connections",
          "agent_mcp_business_grants",
          "agent_mcp_oauth_states",
          "agent_approval_settings",
          "agent_execution_settings",
          "agent_tool_service_settings",
          "agent_tool_service_versions");

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @TempDir Path tempIncrementDir;

  @Test
  void freshV1AndCutoverFromV30AchieveExactSchemaAndFlywayParity() throws Exception {
    createDatabase("fresh_v1");
    createDatabase("cutover_v30");

    String freshUrl = jdbcUrlFor("fresh_v1");
    String cutoverUrl = jdbcUrlFor("cutover_v30");

    // 1. DB A：全新空库使用合并后的 V1__initial_schema.sql 跑 Flyway
    Flyway freshFlyway = configureFlyway(freshUrl, "classpath:db/migration");
    assertThat(freshFlyway.migrate().migrationsExecuted).isEqualTo(1);
    freshFlyway.validate();
    assertThat(freshFlyway.migrate().migrationsExecuted).isZero();

    int expectedV1Checksum;
    SchemaSnapshot freshSnapshot;
    try (Connection freshConn = openConnection(freshUrl)) {
      expectedV1Checksum = querySingleInt(freshConn, "SELECT checksum FROM flyway_schema_history");
      freshSnapshot = captureSchemaSnapshot(freshConn);
      assertThat(querySingleLong(freshConn, "SELECT count(*) FROM agent_memory_review_backfill"))
          .isEqualTo(1L);
    }

    assertThat(freshSnapshot.tables())
        .hasSize(115)
        .containsAll(CRITICAL_RETAINED_AGENT_TABLES)
        .doesNotContainAnyElementsOf(DROPPED_TABLES);
    assertThat(freshSnapshot.columns())
        .contains(
            "agent_tasks.activated_skills:jsonb::NO:'[]'::jsonb",
            "agent_conversations.reasoning_effort:varchar:16:YES:",
            "agent_conversations.initial_reasoning_effort:varchar:16:YES:");
    assertThat(freshSnapshot.indexes())
        .anyMatch(idx -> idx.contains("idx_agent_model_reservations_task_settled_tokens"));
    assertThat(freshSnapshot.constraints())
        .anyMatch(
            con ->
                con.startsWith("agent_events.agent_events_kind_check:")
                    && con.contains("reasoning_effort_changed"));

    // 2. DB B：先回放切库前的 V1–V30 迁移链并写入生产仿真样本数据
    Flyway legacyFlyway = configureFlyway(cutoverUrl, "classpath:db/pre-cutover-v30");
    assertThat(legacyFlyway.migrate().migrationsExecuted).isEqualTo(30);
    legacyFlyway.validate();

    String cutoverSql = Files.readString(resolveCutoverScript());
    try (Connection cutoverConn = openConnection(cutoverUrl)) {
      assertThat(captureSchemaSnapshot(cutoverConn).tables())
          .hasSize(129)
          .containsAll(DROPPED_TABLES);
      seedPreCutoverSampleData(cutoverConn);

      // 3. 执行生产原子切库脚本
      executeMultiStatementSql(cutoverConn, cutoverSql);

      // 4. 验证保留数据 100% 完整、记忆外键置空、Gemini 思考模型开启 reasoning_summary、运行态清零、14 表移除
      assertCutoverDataState(cutoverConn, expectedV1Checksum);

      // 5. 二次执行切库脚本验证幂等性与数据无损
      executeMultiStatementSql(cutoverConn, cutoverSql);
      assertCutoverDataState(cutoverConn, expectedV1Checksum);

      // 6. 对比 DB A 与 DB B 的完整 schema 快照（逐表、逐列、逐约束语义、逐索引、逐视图、逐触发器、逐函数完全一致）
      SchemaSnapshot cutoverSnapshot = captureSchemaSnapshot(cutoverConn);
      assertThat(cutoverSnapshot.tables()).isEqualTo(freshSnapshot.tables());
      assertThat(cutoverSnapshot.columns()).isEqualTo(freshSnapshot.columns());
      assertThat(cutoverSnapshot.constraintMeta()).isEqualTo(freshSnapshot.constraintMeta());
      assertThat(normalizePgArrayCasts(cutoverSnapshot.constraints()))
          .isEqualTo(normalizePgArrayCasts(freshSnapshot.constraints()));
      assertThat(cutoverSnapshot.indexes()).isEqualTo(freshSnapshot.indexes());
      assertThat(normalizePgArrayCasts(cutoverSnapshot.views()))
          .isEqualTo(normalizePgArrayCasts(freshSnapshot.views()));
      assertThat(cutoverSnapshot.triggers()).isEqualTo(freshSnapshot.triggers());
      assertThat(cutoverSnapshot.functions()).isEqualTo(freshSnapshot.functions());
    }

    // 7. 使用新 V1__initial_schema.sql 对 DB B 执行 Flyway.validate() 与幂等 migrate()
    Flyway cutoverNewFlyway = configureFlyway(cutoverUrl, "classpath:db/migration");
    cutoverNewFlyway.validate();
    assertThat(cutoverNewFlyway.migrate().migrationsExecuted).isZero();
    assertThat(cutoverNewFlyway.info().current().getVersion().getVersion()).isEqualTo("1");
    assertThat(cutoverNewFlyway.info().current().getChecksum()).isEqualTo(expectedV1Checksum);

    // 8. 验证切库后的 DB B 可平滑接受后续 V2 增量迁移
    Files.writeString(
        tempIncrementDir.resolve("V2__cutover_parity_probe.sql"),
        "CREATE TABLE public.v2_cutover_probe (id integer PRIMARY KEY);\n");
    Flyway upgradedFlyway =
        configureFlyway(cutoverUrl, "classpath:db/migration", "filesystem:" + tempIncrementDir);
    assertThat(upgradedFlyway.migrate().migrationsExecuted).isEqualTo(1);
    upgradedFlyway.validate();
  }

  private void assertCutoverDataState(Connection conn, int expectedV1Checksum) throws SQLException {
    // 100% 保留非 Agent 与配置/模型/技能/长期记忆/MCP 表行数
    assertThat(querySingleLong(conn, "SELECT count(*) FROM identity_accounts")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM assets")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM knowledge_documents")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM captures")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_skills")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_skill_preferences")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_mcp_connections")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_mcp_business_grants"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_approval_settings")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_execution_settings"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memory_settings")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memory_operations")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memory_review_backfill"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_providers")).isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_provider_versions"))
        .isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_configuration_versions"))
        .isEqualTo(5L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_profiles")).isEqualTo(5L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_profile_versions"))
        .isEqualTo(5L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_catalogs")).isEqualTo(1L);

    // 长期记忆 100% 保留且指向旧会话/旧任务的可空外键已全部置 NULL
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memories")).isEqualTo(2L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM agent_memories WHERE source_conversation_id IS NOT NULL OR"
                    + " source_task_id IS NOT NULL"))
        .isZero();

    // Gemini 思考模型 reasoning_summary 翻为 true；非思考 Gemini 与 Responses 模型保持 false
    Map<String, Boolean> reasoningByConfigId = new LinkedHashMap<>();
    try (Statement st = conn.createStatement();
        ResultSet rs =
            st.executeQuery(
                "SELECT id, reasoning_summary FROM agent_model_configuration_versions ORDER BY"
                    + " id")) {
      while (rs.next()) {
        reasoningByConfigId.put(rs.getString(1), rs.getBoolean(2));
      }
    }
    assertThat(reasoningByConfigId)
        .containsEntry("cfg-gemini-4-neon", true)
        .containsEntry("cfg-gemini-25-pro", true)
        .containsEntry("cfg-gemini-20-flash", false)
        .containsEntry("cfg-gemini-25-image", false)
        .containsEntry("cfg-openai-gpt52", false);

    // 历史 Agent 运行态、定时计划与 AgentScope 断点表全部清零
    for (String runtimeTable :
        List.of(
            "agent_conversations",
            "agent_conversation_messages",
            "agent_tasks",
            "agent_schedules",
            "agent_schedule_occurrences",
            "agent_schedule_calls",
            "agent_scope_session_state",
            "agent_execution_results",
            "agent_memory_reviews",
            "agent_preference_observations")) {
      assertThat(querySingleLong(conn, "SELECT count(*) FROM " + runtimeTable))
          .as("runtime table %s should be empty after cutover", runtimeTable)
          .isZero();
    }

    // 14 张废弃表全部不存在
    Set<String> remainingDropped = new LinkedHashSet<>(captureSchemaSnapshot(conn).tables());
    remainingDropped.retainAll(DROPPED_TABLES);
    assertThat(remainingDropped).isEmpty();

    // flyway_schema_history 仅保留单条 V1 基线记录且 checksum 精确一致
    assertThat(querySingleLong(conn, "SELECT count(*) FROM flyway_schema_history")).isEqualTo(1L);
    assertThat(querySingleInt(conn, "SELECT checksum FROM flyway_schema_history"))
        .isEqualTo(expectedV1Checksum);
  }

  private void seedPreCutoverSampleData(Connection conn) throws SQLException {
    String shaA = "a".repeat(64);
    String shaB = "b".repeat(64);
    String shaC = "c".repeat(64);
    String seedSql =
        """
        INSERT INTO identity_accounts (id, username, password_hash)
        VALUES ('owner-1', 'cutover_user', 'bcrypt-placeholder-hash');

        INSERT INTO assets (id, owner_id, object_key, file_name, content_type, size_bytes, sha256, state, created_at)
        VALUES ('asset-1', 'owner-1', 'owner-1/skill.zip', 'skill.zip', 'application/zip', 128, '%s', 'stored', now());

        INSERT INTO knowledge_documents (id, owner_id, title, content, search_text, revision, created_at, updated_at)
        VALUES (
            'doc-1', 'owner-1', '架构设计笔记',
            '{"schemaVersion":4,"editor":{"type":"doc","content":[]}}'::jsonb,
            '架构设计笔记正文', 1, now(), now()
        );

        INSERT INTO captures (id, owner_id, kind, raw_text, title, revision, created_at, updated_at)
        VALUES ('cap-1', 'owner-1', 'note', '收集卡片正文内容', '收集卡片标题', 1, now(), now());

        INSERT INTO agent_skills (
            id, owner_id, name, description, skill_md, enabled, source_kind, revision,
            file_manifest, bundle_asset_id, bundle_sha256, bundle_size
        ) VALUES (
            'skill-1', 'owner-1', 'diagram-design', '图表设计技能', '# Diagram Design', true, 'upload_zip', 1,
            '["SKILL.md"]'::jsonb, 'asset-1', '%s', 128
        );

        INSERT INTO agent_skill_preferences (owner_id, skill_id, enabled)
        VALUES ('owner-1', 'skill-1', true);

        INSERT INTO agent_mcp_connections (id, owner_id, name, profile, fingerprint, auth_mode)
        VALUES ('mcp-1', 'owner-1', 'GitHub MCP', 'github', '%s', 'none');

        INSERT INTO agent_mcp_business_grants (id, owner_id, connection_id, resource, catalog_hash, tools)
        VALUES ('grant-1', 'owner-1', 'mcp-1', 'repo:donts/kb', '%s', '["list_issues"]'::jsonb);

        INSERT INTO agent_approval_settings (owner_id, default_mode, revision)
        VALUES ('owner-1', 'bypass', 2);

        INSERT INTO agent_execution_settings (owner_id, revision, requested)
        VALUES ('owner-1', 1, '{"sandboxEnabled":true}'::jsonb);

        INSERT INTO agent_memory_settings (owner_id, enabled, revision, evidence_after, evidence_message_id)
        VALUES ('owner-1', true, 1, now(), 'msg-1');

        INSERT INTO agent_memory_operations (owner_id, operation_id, fingerprint, result)
        VALUES ('owner-1', 'mem-op-1', '%s', '{"status":"ok"}'::jsonb);

        -- 模型提供方与 5 个档案版本（Gemini 思考×2、Gemini 非思考/图像×2、OpenAI Responses×1）
        BEGIN;
        INSERT INTO agent_model_providers (id, owner_id, name, current_version_id, revision, archived)
        VALUES
            ('prov-gemini', 'owner-1', 'Google Gemini', 'pv-gemini', 1, false),
            ('prov-openai', 'owner-1', 'OpenAI', 'pv-openai', 1, false);

        INSERT INTO agent_model_provider_versions (
            id, owner_id, provider_id, api_style, base_url, credential, credential_binding, use_proxy
        ) VALUES
            ('pv-gemini', 'owner-1', 'prov-gemini', 'gemini', 'https://generativelanguage.googleapis.com', 'enc-cred-1', 'bind-1', false),
            ('pv-openai', 'owner-1', 'prov-openai', 'responses', 'https://api.openai.com/v1', 'enc-cred-2', 'bind-2', false);

        INSERT INTO agent_model_configuration_versions (
            id, owner_id, revision, model_name, enabled, reasoning_summary, provider_version_id
        ) VALUES
            ('cfg-gemini-4-neon', 'owner-1', 1, 'gemini-4-neon', true, false, 'pv-gemini'),
            ('cfg-gemini-25-pro', 'owner-1', 2, 'models/gemini-2.5-pro:free', true, false, 'pv-gemini'),
            ('cfg-gemini-20-flash', 'owner-1', 3, 'gemini-2.0-flash', true, false, 'pv-gemini'),
            ('cfg-gemini-25-image', 'owner-1', 4, 'gemini-2.5-flash-image', true, false, 'pv-gemini'),
            ('cfg-openai-gpt52', 'owner-1', 5, 'gpt-5.2', true, false, 'pv-openai');

        INSERT INTO agent_model_profiles (id, owner_id, revision, name, current_version_id, archived, provider_id)
        VALUES
            ('prof-1', 'owner-1', 1, 'Gemini 4 Neon', 'cfg-gemini-4-neon', false, 'prov-gemini'),
            ('prof-2', 'owner-1', 1, 'Gemini 2.5 Pro', 'cfg-gemini-25-pro', false, 'prov-gemini'),
            ('prof-3', 'owner-1', 1, 'Gemini 2.0 Flash', 'cfg-gemini-20-flash', false, 'prov-gemini'),
            ('prof-4', 'owner-1', 1, 'Gemini 2.5 Image', 'cfg-gemini-25-image', false, 'prov-gemini'),
            ('prof-5', 'owner-1', 1, 'GPT-5.2', 'cfg-openai-gpt52', false, 'prov-openai');

        INSERT INTO agent_model_profile_versions (profile_id, owner_id, version_id, profile_revision, options)
        VALUES
            ('prof-1', 'owner-1', 'cfg-gemini-4-neon', 1, '{"outputCapSource":"explicit"}'::jsonb),
            ('prof-2', 'owner-1', 'cfg-gemini-25-pro', 1, '{"outputCapSource":"explicit"}'::jsonb),
            ('prof-3', 'owner-1', 'cfg-gemini-20-flash', 1, '{"outputCapSource":"explicit"}'::jsonb),
            ('prof-4', 'owner-1', 'cfg-gemini-25-image', 1, '{"outputCapSource":"explicit"}'::jsonb),
            ('prof-5', 'owner-1', 'cfg-openai-gpt52', 1, '{"outputCapSource":"explicit"}'::jsonb);

        INSERT INTO agent_model_catalogs (owner_id, revision, default_source, default_profile_id)
        VALUES ('owner-1', 1, 'personal', 'prof-1');
        COMMIT;

        -- 历史 Agent 会话、消息、任务（含父子与循环引用）、定时计划、AgentScope 断点、废弃表与引用旧会话/任务的长期记忆
        INSERT INTO agent_conversations (id, owner_id, operation_id, title, reasoning_effort)
        VALUES ('conv-1', 'owner-1', 'conv-op-1', '历史长对话', 'high');

        INSERT INTO agent_conversation_messages (
            id, conversation_id, owner_id, operation_id, role, kind, content, action
        ) VALUES ('msg-1', 'conv-1', 'owner-1', 'task-op-1', 'user', 'user_input', '帮我写一篇技术笔记', 'new_task');

        INSERT INTO agent_tasks (
            id, conversation_id, owner_id, operation_id, session_digest, goal, status,
            model_id, model_version, original_goal, trigger_message_id
        ) VALUES (
            'task-1', 'conv-1', 'owner-1', 'task-op-1', '%s', '帮我写一篇技术笔记', 'completed',
            'prof-1', 'cfg-gemini-4-neon', '帮我写一篇技术笔记', 'msg-1'
        );

        INSERT INTO agent_tasks (
            id, conversation_id, owner_id, operation_id, session_digest, goal, status,
            model_id, model_version, original_goal, parent_task_id, rework_of_task_id
        ) VALUES (
            'task-2', 'conv-1', 'owner-1', 'task-op-2', '%s', '返工任务', 'completed',
            'prof-1', 'cfg-gemini-4-neon', '返工任务', 'task-1', 'task-1'
        );

        UPDATE agent_conversation_messages
        SET linked_task_id = 'task-1', target_task_id = 'task-1', target_goal_revision = 1
        WHERE id = 'msg-1';

        INSERT INTO agent_schedules (
            id, owner_id, conversation_id, created_by_task_id, session_digest, instruction,
            type, cron, time_zone, status, next_run_at
        ) VALUES (
            'sched-1', 'owner-1', 'conv-1', 'task-1', '%s', '每日整理收集箱',
            'cron', '0 9 * * *', 'Asia/Shanghai', 'active', now() + interval '1 day'
        );

        INSERT INTO agent_schedule_occurrences (task_id, schedule_id, scheduled_for)
        VALUES ('task-2', 'sched-1', now());

        INSERT INTO agent_schedule_calls (task_id, goal_revision, call_id, fingerprint, result)
        VALUES ('task-1', 1, 'call-sched-1', '%s', '{"ok":true}'::jsonb);

        INSERT INTO agent_scope_session_state (session_id, state_key, item_index, state_data)
        VALUES ('task:task-1', 'memory', 0, '{"messages":[]}');

        INSERT INTO agent_execution_results (
            ref, owner_id, task_id, goal_revision, call_id, sha256, byte_length, inline_bytes, expires_at
        ) VALUES (
            'exec-res-1', 'owner-1', 'task-1', 1, 'call-1', '%s', 4, decode('74657374', 'hex'), now() + interval '1 day'
        );

        INSERT INTO agent_memories (
            id, owner_id, content, source_conversation_id, source_task_id,
            preference_key, preference_topic, scope
        ) VALUES
            ('mem-1', 'owner-1', '中文技术笔记保持克制客观语气', 'conv-1', 'task-1', '%s', '写作风格', 'knowledge'),
            ('mem-2', 'owner-1', '默认使用 PostgreSQL 17 语法', NULL, NULL, '%s', '数据库偏好', 'backend');

        INSERT INTO agent_preference_observations (
            owner_id, preference_key, assertion_hash, task_id, source_message_id,
            preference_topic, scope, quote_start, quote_length
        ) VALUES (
            'owner-1', '%s', '%s', 'task-1', 'msg-1', '写作风格', 'knowledge', 1, 5
        );

        INSERT INTO agent_memory_reviews (message_id, owner_id, source_created_at)
        VALUES ('msg-1', 'owner-1', now());

        -- 废弃表样本数据，确保 DROP TABLE IF EXISTS ... CASCADE 清理干净
        INSERT INTO agent_document_candidates (
            id, owner_id, task_id, goal_revision, target_key, version, state, snapshot
        ) VALUES ('cand-1', 'owner-1', 'task-1', 1, 'create:1', 1, 'READY', '{}'::jsonb);

        INSERT INTO agent_document_artifacts (
            id, version, owner_id, task_id, goal_revision, call_id, input_hash, run_id, fencing, state, snapshot
        ) VALUES ('art-1', 1, 'owner-1', 'task-1', 1, 'call-art-1', '%s', 'run-1', 1, 'READY', '{}'::jsonb);

        INSERT INTO agent_tavily_research (
            id, owner_id, task_id, goal_revision, input_hash, credential_version, state
        ) VALUES ('res-1', 'owner-1', 'task-1', 1, '%s', 'v1', 'PREPARED');

        INSERT INTO agent_tool_asks (
            owner_id, task_id, goal_revision, call_id, tool_name, input_hash
        ) VALUES ('owner-1', 'task-1', 1, 'ask-1', 'prepare_document_create', '%s');

        INSERT INTO agent_correction_progress (
            task_id, owner_id, goal_revision, object_kind, object_id, source_hash, diagnostics_hash, consecutive
        ) VALUES ('task-1', 'owner-1', 1, 'candidate', 'cand-1', '%s', '%s', 1);
        """
            .formatted(
                shaA, shaA, shaA, shaB, shaA, shaA, shaA, shaA, shaB, shaA, shaA, shaB, shaC, shaB,
                shaA, shaA, shaB, shaA, shaB);

    executeMultiStatementSql(conn, seedSql);
  }

  private void createDatabase(String dbName) throws SQLException {
    try (Connection admin =
            DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement st = admin.createStatement()) {
      st.execute("CREATE DATABASE " + dbName);
    }
  }

  private String jdbcUrlFor(String dbName) {
    return String.format(
        "jdbc:postgresql://%s:%d/%s", POSTGRES.getHost(), POSTGRES.getFirstMappedPort(), dbName);
  }

  private Connection openConnection(String jdbcUrl) throws SQLException {
    return DriverManager.getConnection(jdbcUrl, POSTGRES.getUsername(), POSTGRES.getPassword());
  }

  private Flyway configureFlyway(String jdbcUrl, String... locations) {
    return Flyway.configure()
        .dataSource(jdbcUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
        .cleanDisabled(true)
        .locations(locations)
        .load();
  }

  private Path resolveCutoverScript() {
    List<Path> candidates =
        List.of(
            Path.of("../scripts/prod_cutover_v3_harness.sql"),
            Path.of("backend/scripts/prod_cutover_v3_harness.sql"),
            Path.of("scripts/prod_cutover_v3_harness.sql"));
    for (Path candidate : candidates) {
      if (Files.isRegularFile(candidate)) {
        return candidate.toAbsolutePath().normalize();
      }
    }
    throw new IllegalStateException("Cannot locate backend/scripts/prod_cutover_v3_harness.sql");
  }

  private void executeMultiStatementSql(Connection conn, String sql) throws SQLException {
    boolean previousAutoCommit = conn.getAutoCommit();
    conn.setAutoCommit(true);
    try (Statement st = conn.createStatement()) {
      st.execute(sql);
      while (st.getMoreResults() || st.getUpdateCount() != -1) {
        // 消费多语句执行的全部结果帧，确保异常不会滞后
      }
    } finally {
      conn.setAutoCommit(previousAutoCommit);
    }
  }

  private int querySingleInt(Connection conn, String sql) throws SQLException {
    try (Statement st = conn.createStatement();
        ResultSet rs = st.executeQuery(sql)) {
      assertThat(rs.next()).isTrue();
      int value = rs.getInt(1);
      assertThat(rs.next()).isFalse();
      return value;
    }
  }

  private long querySingleLong(Connection conn, String sql) throws SQLException {
    try (Statement st = conn.createStatement();
        ResultSet rs = st.executeQuery(sql)) {
      assertThat(rs.next()).isTrue();
      long value = rs.getLong(1);
      assertThat(rs.next()).isFalse();
      return value;
    }
  }

  private List<String> queryStringList(Connection conn, String sql) throws SQLException {
    List<String> rows = new ArrayList<>();
    try (Statement st = conn.createStatement();
        ResultSet rs = st.executeQuery(sql)) {
      while (rs.next()) {
        rows.add(rs.getString(1));
      }
    }
    return rows;
  }

  private List<String> normalizePgArrayCasts(List<String> defs) {
    // PostgreSQL pg_get_constraintdef 对 V1-V30 IN(...) 写出的 ((ARRAY['a'::character
    // varying,...])::text[])
    // 与 pg_dump 往返后的 (ARRAY[('a'::character varying)::text,...]) 在 AST 语义上完全等价。
    return defs.stream()
        .map(
            def ->
                def.replaceAll("\\(('[^']*')::character varying\\)::text", "$1::character varying")
                    .replaceAll("\\(ARRAY\\[([^\\]]+)\\]\\)::text\\[\\]", "ARRAY[$1]"))
        .toList();
  }

  private SchemaSnapshot captureSchemaSnapshot(Connection conn) throws SQLException {
    List<String> tables =
        queryStringList(
            conn,
            """
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_type = 'BASE TABLE'
              AND table_name <> 'flyway_schema_history'
            ORDER BY table_name
            """);
    List<String> columns =
        queryStringList(
            conn,
            """
            SELECT table_name || '.' || column_name || ':' || udt_name || ':' ||
                   COALESCE(character_maximum_length::text, '') || ':' || is_nullable || ':' ||
                   COALESCE(column_default, '')
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name <> 'flyway_schema_history'
            ORDER BY table_name, ordinal_position
            """);
    List<String> constraintMeta =
        queryStringList(
            conn,
            """
            SELECT conrelid::regclass::text || '.' || conname || ':' || contype::text ||
                   CASE WHEN contype IN ('p', 'u', 'f') THEN ':' || pg_get_constraintdef(oid) ELSE '' END
            FROM pg_constraint
            WHERE connamespace = 'public'::regnamespace
              AND conrelid::regclass::text <> 'flyway_schema_history'
            ORDER BY 1
            """);
    List<String> constraints =
        queryStringList(
            conn,
            """
            SELECT conrelid::regclass::text || '.' || conname || ':' || contype::text || ':' ||
                   pg_get_constraintdef(oid)
            FROM pg_constraint
            WHERE connamespace = 'public'::regnamespace
              AND conrelid::regclass::text <> 'flyway_schema_history'
            ORDER BY 1
            """);
    List<String> indexes =
        queryStringList(
            conn,
            """
            SELECT tablename || '.' || indexname || ':' || indexdef
            FROM pg_indexes
            WHERE schemaname = 'public'
              AND tablename <> 'flyway_schema_history'
            ORDER BY 1
            """);
    List<String> views =
        queryStringList(
            conn,
            """
            SELECT viewname || ':' || definition
            FROM pg_views
            WHERE schemaname = 'public'
            ORDER BY viewname
            """);
    List<String> triggers =
        queryStringList(
            conn,
            """
            SELECT c.relname || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid)
            FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND NOT t.tgisinternal
            ORDER BY 1
            """);
    List<String> functions =
        queryStringList(
            conn,
            """
            SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' ||
                   pg_get_functiondef(p.oid)
            FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND NOT EXISTS (
                  SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
              )
            ORDER BY 1
            """);
    return new SchemaSnapshot(
        tables, columns, constraintMeta, constraints, indexes, views, triggers, functions);
  }

  private record SchemaSnapshot(
      List<String> tables,
      List<String> columns,
      List<String> constraintMeta,
      List<String> constraints,
      List<String> indexes,
      List<String> views,
      List<String> triggers,
      List<String> functions) {}
}
