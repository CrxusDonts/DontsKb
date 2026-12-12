package com.donts.backend.app.db;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * 独立 PostgreSQL Testcontainers 验收测试（Phase 2 / Option 1b）：
 * 验证单文件 81 表新 {@code V1__initial_schema.sql} 空库迁移、
 * 非 superuser（模拟现网 {@code dontskb}）执行原子无损切库脚本
 * {@code backend/scripts/prod_cutover_v4_schema_consolidation.sql}（{@code V1}–{@code V4} 119 表 →
 * 新 {@code V1} 81 表）的 100% 数据无损与 100% 结构等价、精确 Flyway checksum 对齐及防重入守卫。
 */
@Testcontainers
class ProdCutoverParityIT {
  private static final String APP_ROLE = "dontskb";
  private static final String APP_PASSWORD = "dontskb-cutover-password";

  private static final Set<String> DROPPED_CONSOLIDATED_TABLES =
      Set.of(
          // V5 (9 -> 1)
          "agent_operations",
          "agent_approval_settings_operations",
          "agent_conversation_model_operations",
          "agent_embedding_operations",
          "agent_execution_settings_operations",
          "agent_memory_operations",
          "agent_model_profile_operations",
          "agent_model_provider_operations",
          "agent_tool_service_operations",
          // V6 (7 -> 1)
          "agent_approval_settings",
          "agent_execution_settings",
          "agent_memory_settings",
          "agent_embedding_settings",
          "agent_model_catalogs",
          "agent_skill_preferences",
          "agent_memory_review_backfill",
          // V7 (6 -> 1)
          "agent_model_configuration_versions",
          "agent_model_catalog_cursors",
          "agent_conversation_model_selections",
          "agent_model_request_bindings",
          "agent_model_reservations",
          "agent_mcp_oauth_states",
          // V8 (12 -> 2)
          "agent_task_capabilities",
          "agent_execution_policies",
          "agent_task_sandbox",
          "agent_task_tool_services",
          "agent_schedule_occurrences",
          "agent_task_context_snapshots",
          "agent_task_results",
          "agent_tool_attempts",
          "agent_schedule_calls",
          "agent_delegation_calls",
          "agent_mcp_calls",
          "agent_sandbox_commands",
          // V9 (4 -> 0)
          "agent_stream_segments",
          "agent_stream_batches",
          "agent_preference_observations",
          "agent_delegated_task_steps",
          // V10 (6 -> 1)
          "settings_preferences",
          "knowledge_document_navigation_state",
          "knowledge_document_checkpoints",
          "knowledge_document_creations",
          "knowledge_content_edits",
          "exchange_import_operations");

  private static final Set<String> PROTECTED_AND_NEW_TABLES =
      Set.of(
          "agent_idempotency_operations",
          "agent_account_settings",
          "agent_model_profile_versions",
          "agent_model_calls",
          "agent_task_revisions",
          "agent_tool_calls",
          "agent_task_mcp_business_access",
          "agent_memory_embeddings",
          "agent_episode_embeddings",
          "asset_ephemeral_expirations",
          "knowledge_document_navigation",
          "knowledge_operations");

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @TempDir Path tempIncrementDir;

  @Test
  void freshV1AndNonSuperuserCutoverFromV4AchieveExactSchemaDataAndFlywayParity() throws Exception {
    createNonSuperuserRole();
    createPreProvisionedDatabase("fresh_v1");
    createPreProvisionedDatabase("cutover_v4");

    String freshUrl = jdbcUrlFor("fresh_v1");
    String cutoverUrl = jdbcUrlFor("cutover_v4");

    // 1. DB A：非 superuser 角色在预装 pg_trgm/vector 的空库上跑全新单文件 V1__initial_schema.sql（锁定 target=1
    // 比对切库基线）
    Flyway freshFlyway =
        configureFlyway(freshUrl, APP_ROLE, APP_PASSWORD, "1", "classpath:db/migration");
    assertThat(freshFlyway.migrate().migrationsExecuted).isEqualTo(1);
    freshFlyway.validate();
    assertThat(freshFlyway.migrate().migrationsExecuted).isZero();

    int expectedV1Checksum;
    SchemaSnapshot freshSnapshot;
    try (Connection freshConn = openConnection(freshUrl, APP_ROLE, APP_PASSWORD)) {
      expectedV1Checksum = querySingleInt(freshConn, "SELECT checksum FROM flyway_schema_history");
      freshSnapshot = captureSchemaSnapshot(freshConn);
    }

    assertThat(freshSnapshot.tables())
        .hasSize(81)
        .containsAll(PROTECTED_AND_NEW_TABLES)
        .doesNotContainAnyElementsOf(DROPPED_CONSOLIDATED_TABLES);
    assertThat(freshSnapshot.views()).hasSize(8);
    assertThat(freshSnapshot.functions()).hasSize(8);
    assertThat(freshSnapshot.indexes()).filteredOn(idx -> idx.contains("USING hnsw")).hasSize(8);

    // 2. DB B：非 superuser 角色回放现网真实 V1–V4（119 表）并灌入全业务 + Agent + 3072 维向量样本数据
    Flyway legacyFlyway =
        configureFlyway(cutoverUrl, APP_ROLE, APP_PASSWORD, null, "classpath:db/pre-cutover-v4");
    assertThat(legacyFlyway.migrate().migrationsExecuted).isEqualTo(4);
    legacyFlyway.validate();

    String cutoverSql = Files.readString(resolveCutoverScript());
    try (Connection cutoverConn = openConnection(cutoverUrl, APP_ROLE, APP_PASSWORD)) {
      assertThat(captureSchemaSnapshot(cutoverConn).tables())
          .hasSize(119)
          .containsAll(DROPPED_CONSOLIDATED_TABLES);

      seedPreCutoverV4SampleData(cutoverConn);

      // 3. 以非 superuser（dontskb）单事务执行原子无损切库脚本
      executeMultiStatementSql(cutoverConn, cutoverSql);

      // 4. 校验 100% 数据无损（覆盖全部 6 批整合与非整合业务表 + 3072 维向量）
      assertCutoverLosslessData(cutoverConn, expectedV1Checksum);

      // 5. 二次执行必须被 V4 守卫安全拒绝并保持数据与状态完全不变
      try (Connection retryConn = openConnection(cutoverUrl, APP_ROLE, APP_PASSWORD)) {
        assertThatThrownBy(() -> executeMultiStatementSql(retryConn, cutoverSql))
            .isInstanceOf(SQLException.class)
            .hasMessageContaining("Refusing cutover");
      }
      assertCutoverLosslessData(cutoverConn, expectedV1Checksum);

      // 6. 与全新 V1 空库做全量 Schema 等价比对（表、列、约束、索引、视图、触发器、函数 100% 一致）
      SchemaSnapshot cutoverSnapshot = captureSchemaSnapshot(cutoverConn);
      assertThat(cutoverSnapshot.tables()).isEqualTo(freshSnapshot.tables());
      assertThat(cutoverSnapshot.columns()).isEqualTo(freshSnapshot.columns());
      assertThat(cutoverSnapshot.constraintMeta()).isEqualTo(freshSnapshot.constraintMeta());
      assertThat(normalizePgSyntax(cutoverSnapshot.constraints()))
          .isEqualTo(normalizePgSyntax(freshSnapshot.constraints()));
      assertThat(normalizePgSyntax(cutoverSnapshot.indexes()))
          .isEqualTo(normalizePgSyntax(freshSnapshot.indexes()));
      assertThat(normalizePgSyntax(cutoverSnapshot.views()))
          .isEqualTo(normalizePgSyntax(freshSnapshot.views()));
      assertThat(cutoverSnapshot.triggers()).isEqualTo(freshSnapshot.triggers());
      assertThat(cutoverSnapshot.functions()).isEqualTo(freshSnapshot.functions());

      // 6.5 验证 agent_skills 无附带文件 NULL bundle 合法、不一致组合被 CHECK 约束拦截（仅回滚探针）
      verifyAgentSkillsBundleConstraint(cutoverConn);
    }

    // 7. 使用新 V1__initial_schema.sql 对切库后的 DB B 执行真实 Flyway.validate() 与幂等 migrate()
    Flyway cutoverNewFlyway =
        configureFlyway(cutoverUrl, APP_ROLE, APP_PASSWORD, "1", "classpath:db/migration");
    cutoverNewFlyway.validate();
    assertThat(cutoverNewFlyway.migrate().migrationsExecuted).isZero();
    assertThat(cutoverNewFlyway.info().current().getVersion().getVersion()).isEqualTo("1");
    assertThat(cutoverNewFlyway.info().current().getChecksum()).isEqualTo(expectedV1Checksum);

    // 8. 切库后按顺序应用当前全部增量，校验再次启动不会重复执行。
    Flyway upgradedFlyway =
        configureFlyway(cutoverUrl, APP_ROLE, APP_PASSWORD, null, "classpath:db/migration");
    var versions = List.of("2", "3", "4", "5", "5.1", "6");
    assertThat(upgradedFlyway.migrate().migrationsExecuted).isEqualTo(versions.size());
    upgradedFlyway.validate();
    assertThat(upgradedFlyway.migrate().migrationsExecuted).isZero();
    try (Connection upgradedConn = openConnection(cutoverUrl, APP_ROLE, APP_PASSWORD)) {
      assertThat(
              queryStringList(
                  upgradedConn,
                  "SELECT version FROM flyway_schema_history WHERE success AND version <> '1'"
                      + " ORDER BY installed_rank"))
          .containsExactlyElementsOf(versions);
      SchemaSnapshot upgradedSnapshot = captureSchemaSnapshot(upgradedConn);
      assertThat(upgradedSnapshot.tables()).hasSize(82).contains("document_shares");
      assertThat(upgradedSnapshot.constraints())
          .contains(
              "agent_task_deliveries.agent_task_deliveries_pkey:p:PRIMARY KEY (task_id, goal_revision, id)");
      assertThat(upgradedSnapshot.indexes())
          .anyMatch(
              index -> index.startsWith("asset_upload_requests.asset_pending_temporary_uploads:"))
          .noneMatch(
              index -> index.startsWith("asset_upload_requests.asset_unsettled_run_uploads:"));
      assertThat(upgradedSnapshot.views()).isEmpty();
      assertThat(upgradedSnapshot.triggers()).isEmpty();
      assertThat(upgradedSnapshot.functions()).isEmpty();
      assertThat(
              querySingleLong(
                  upgradedConn,
                  "SELECT count(*) FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid"
                      + " JOIN pg_namespace n ON n.oid = c.relnamespace"
                      + " WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')"
                      + " AND con.contype IN ('f', 'c')"))
          .isZero();
    }
  }

  private void assertCutoverLosslessData(Connection conn, int expectedV1Checksum)
      throws SQLException {
    // 1. 核心非 Agent 业务表 100% 无损保留
    assertThat(querySingleLong(conn, "SELECT count(*) FROM identity_accounts")).isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM assets")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM asset_ephemeral_expirations"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM knowledge_documents")).isEqualTo(3L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM knowledge_document_blocks"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM knowledge_document_versions"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM captures")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM capture_entries")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM publishing_sites")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM publishing_posts")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM publishing_versions")).isEqualTo(1L);

    // 2. Batch 6 (V10): 账号偏好、导航收藏/访问、里程碑摘要、knowledge_operations 3 作用域
    assertThat(
            querySingleString(
                conn,
                "SELECT (preferences->>'theme') || '|' || (preferences->>'documentFont') || '|' ||"
                    + " (preferences->>'documentWidth') FROM identity_accounts WHERE id='owner-1'"))
        .isEqualTo("dark|serif|wide");
    assertThat(
            querySingleString(
                conn, "SELECT preferences::text FROM identity_accounts WHERE id='owner-2'"))
        .isEqualTo("{}");
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM knowledge_document_navigation WHERE owner_id='owner-1'"
                    + " AND favorited_at IS NOT NULL AND visited_at IS NOT NULL"))
        .isEqualTo(2L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM knowledge_document_navigation WHERE document_id='doc-trash'"
                    + " AND parent_id IS NULL AND \"position\" IS NULL"))
        .isEqualTo(1L);
    assertThat(
            querySingleString(
                conn,
                "SELECT checkpoint_summary FROM knowledge_document_versions"
                    + " WHERE document_id='doc-root' AND revision=1"))
        .isEqualTo("历史里程碑");
    assertThat(
            querySingleLong(
                conn, "SELECT count(*) FROM knowledge_operations WHERE owner_id='owner-1'"))
        .isEqualTo(4L);

    // 3. Batch 1 (V5) + V7 cursor + V9 stream_batch: 统一幂等表（含孤儿过滤）
    assertThat(
            querySingleLong(
                conn, "SELECT count(*) FROM agent_idempotency_operations WHERE owner_id='orphan'"))
        .isZero();
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM agent_idempotency_operations WHERE owner_id='owner-1'"
                    + " AND scope IN ('approval_action','approval_settings','conversation_model',"
                    + "'embedding_settings','execution_settings','memory','model_profile',"
                    + "'model_provider','tool_service')"))
        .isEqualTo(9L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM agent_idempotency_operations WHERE owner_id='owner-1'"
                    + " AND scope='model_catalog_cursor'"))
        .isEqualTo(1L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM agent_idempotency_operations WHERE owner_id='owner-1'"
                    + " AND scope='stream_batch'"))
        .isEqualTo(2L);

    // 4. Batch 2 (V6): agent_account_settings（含 0-revision 保留与 skill_preferences 聚合）
    assertThat(
            querySingleLong(
                conn, "SELECT count(*) FROM agent_account_settings WHERE owner_id='owner-1'"))
        .isEqualTo(6L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT revision FROM agent_account_settings WHERE owner_id='owner-1'"
                    + " AND setting_type='execution'"))
        .isZero();
    assertThat(
            querySingleLong(
                conn,
                "SELECT revision FROM agent_account_settings WHERE owner_id='owner-2'"
                    + " AND setting_type='approval'"))
        .isZero();
    assertThat(
            querySingleString(
                conn,
                "SELECT (value->'overrides'->>'skill-1') || '|' ||"
                    + " (value->'overrides'->>'builtin:alpha') FROM agent_account_settings"
                    + " WHERE owner_id='owner-1' AND setting_type='skill_preferences'"))
        .isEqualTo("true|false");

    // 5. Batch 3 (V7): 模型统一版本（含孤儿历史版本）、会话属性（含显式 null）、模型调用 + 视图、MCP OAuth
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_profile_versions"))
        .isEqualTo(2L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM agent_model_profile_versions"
                    + " WHERE version_id='cfg-orphan' AND profile_id IS NULL"))
        .isEqualTo(1L);
    assertThat(
            querySingleString(
                conn,
                "SELECT attributes->'modelSelection'->>'profileId' FROM agent_conversations"
                    + " WHERE id='conv-1'"))
        .isEqualTo("prof-1");
    assertThat(
            querySingleString(
                conn,
                "SELECT (attributes->'modelSelection')::text FROM agent_conversations"
                    + " WHERE id='conv-2'"))
        .isEqualTo("null");
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_model_calls")).isEqualTo(3L);
    assertThat(
            querySingleLong(
                conn,
                "SELECT known_tokens FROM agent_workspace_model_requests WHERE owner_id='owner-1'"))
        .isEqualTo(620L);
    assertThat(
            querySingleString(
                conn, "SELECT oauth_state_hash FROM agent_mcp_connections WHERE id='mcp-1'"))
        .isEqualTo("1".repeat(64));
    assertThat(
            querySingleLong(
                conn,
                "SELECT count(*) FROM agent_mcp_connections WHERE id='mcp-2'"
                    + " AND oauth_state_hash IS NULL AND oauth_state IS NULL"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_task_mcp_business_access"))
        .isEqualTo(1L);

    // 6. Batch 4 (V8): 任务旁路属性、agent_budget_limit、schedule_id、轮次合并、5 类工具调用（含 200 字符）
    assertThat(querySingleInt(conn, "SELECT agent_budget_limit('task-1', 'model')")).isEqualTo(55);
    assertThat(querySingleString(conn, "SELECT schedule_id FROM agent_tasks WHERE id='task-2'"))
        .isEqualTo("sched-1");
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memory_review_sources"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_task_revisions")).isEqualTo(3L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_tool_calls")).isEqualTo(6L);
    assertThat(
            querySingleInt(
                conn, "SELECT char_length(call_id) FROM agent_tool_calls WHERE call_kind='mcp'"))
        .isEqualTo(200);

    // 7. Batch 5 (V9): 流式序号、记忆三态 + 3072 维 pgvector 向量完整保留、委派子步骤 JSONB 有序聚合
    assertThat(querySingleLong(conn, "SELECT last_stream_ordinal FROM agent_runs WHERE id='run-1'"))
        .isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_stream_messages")).isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_conversations")).isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_conversation_messages"))
        .isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_tasks")).isEqualTo(2L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memories")).isEqualTo(4L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memories WHERE status='active'"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memories WHERE status='revoked'"))
        .isEqualTo(1L);
    assertThat(querySingleLong(conn, "SELECT count(*) FROM agent_memories WHERE status='pending'"))
        .isEqualTo(2L);
    assertThat(
            querySingleInt(
                conn,
                "SELECT embedding_dim FROM agent_memory_embeddings WHERE memory_id='mem-active'"))
        .isEqualTo(3072);
    assertThat(
            querySingleInt(
                conn,
                "SELECT vector_dims(embedding) FROM agent_memory_embeddings"
                    + " WHERE memory_id='mem-active'"))
        .isEqualTo(3072);
    assertThat(
            querySingleInt(
                conn,
                "SELECT vector_dims(embedding) FROM agent_episode_embeddings"
                    + " WHERE task_id='task-1'"))
        .isEqualTo(3072);
    assertThat(
            querySingleString(
                conn,
                "SELECT (steps->0->>'stepNo') || ':' || (steps->0->>'title') || ',' ||"
                    + " (steps->1->>'stepNo') || ':' || (steps->1->>'title') || ',' ||"
                    + " (steps->2->>'stepNo') || ':' || (steps->2->>'title')"
                    + " FROM agent_delegated_tasks WHERE id='child-1'"))
        .isEqualTo("1:第一步,2:第二步,3:第三步");

    // 8. 全部 44 张历史被合并旧表均不存在，flyway_schema_history 精确匹配新 V1 checksum
    Set<String> remainingDropped = new LinkedHashSet<>(captureSchemaSnapshot(conn).tables());
    remainingDropped.retainAll(DROPPED_CONSOLIDATED_TABLES);
    assertThat(remainingDropped).isEmpty();
    assertThat(querySingleLong(conn, "SELECT count(*) FROM flyway_schema_history")).isEqualTo(1L);
    assertThat(querySingleInt(conn, "SELECT checksum FROM flyway_schema_history"))
        .isEqualTo(expectedV1Checksum);
  }

  private void seedPreCutoverV4SampleData(Connection conn) throws SQLException {
    String shaA = "a".repeat(64);
    String shaB = "b".repeat(64);
    String shaC = "c".repeat(64);
    String shaD = "d".repeat(64);
    String longCallId = "c".repeat(200);
    String longToolName = "t".repeat(200);
    String vector3072 =
        "["
            + IntStream.range(0, 3072)
                .mapToObj(i -> i == 0 ? "1" : (i == 1 ? "0.5" : "0"))
                .collect(Collectors.joining(","))
            + "]";

    String seedSql =
        """
        BEGIN;

        -- 账号与偏好（owner-1 有偏好，owner-2 无偏好行）
        INSERT INTO identity_accounts (id, username, password_hash)
        VALUES
            ('owner-1', 'cutover_alice', 'bcrypt-placeholder-hash-1'),
            ('owner-2', 'cutover_bob', 'bcrypt-placeholder-hash-2');

        INSERT INTO settings_preferences (owner_id, theme, document_font, document_width)
        VALUES ('owner-1', 'dark', 'serif', 'wide');

        -- 附件与受保护的 asset_ephemeral_expirations
        INSERT INTO assets (id, owner_id, object_key, file_name, content_type, size_bytes, sha256, state, created_at)
        VALUES ('asset-1', 'owner-1', 'owner-1/bundle.zip', 'bundle.zip', 'application/zip', 128, '%s', 'stored', now());

        INSERT INTO asset_ephemeral_objects (id, owner_id, operation_id, object_key, file_name, content_type, state, size_bytes, sha256, created_at, expires_at)
        VALUES ('temp-1', 'owner-1', 'temp-op-1', 'owner-1/temp/1.bin', '1.bin', 'application/octet-stream', 'stored', 64, '%s', now(), now() + interval '7 days');

        INSERT INTO asset_ephemeral_expirations (owner_id, operation_id, temporary_id)
        VALUES ('owner-1', 'exp-op-1', 'temp-1');

        -- 知识库文档、块、版本、检查点、导航、导航状态与 3 张知识库幂等表
        INSERT INTO knowledge_documents (id, owner_id, title, content, search_text, revision, created_at, updated_at, trashed_at)
        VALUES
            ('doc-root', 'owner-1', '根文档', '{"schemaVersion":4,"editor":{"type":"doc","content":[]}}'::jsonb, '根文档正文', 1, now(), now(), NULL),
            ('doc-child', 'owner-1', '子文档', '{"schemaVersion":4,"editor":{"type":"doc","content":[]}}'::jsonb, '子文档正文', 1, now(), now(), NULL),
            ('doc-trash', 'owner-1', '回收文档', '{"schemaVersion":4,"editor":{"type":"doc","content":[]}}'::jsonb, '回收正文', 1, now(), now(), now());

        INSERT INTO knowledge_document_blocks (owner_id, document_id, block_id, text, "position")
        VALUES ('owner-1', 'doc-root', 'b-1', '根文档正文', 0);

        INSERT INTO knowledge_document_versions (document_id, owner_id, revision, title, content, saved_at)
        VALUES ('doc-root', 'owner-1', 1, '根文档', '{"schemaVersion":4,"editor":{"type":"doc","content":[]}}'::jsonb, now());

        INSERT INTO knowledge_document_checkpoints (owner_id, document_id, revision, summary, created_at)
        VALUES ('owner-1', 'doc-root', 1, '历史里程碑', now());

        INSERT INTO knowledge_document_navigation (document_id, owner_id, parent_id, "position")
        VALUES
            ('doc-root', 'owner-1', NULL, 0),
            ('doc-child', 'owner-1', 'doc-root', 0);

        INSERT INTO knowledge_document_navigation_state (owner_id, document_id, favorited_at, visited_at)
        VALUES
            ('owner-1', 'doc-child', now(), now()),
            ('owner-1', 'doc-trash', now(), now());

        INSERT INTO knowledge_document_creations (owner_id, operation_id, request_hash, document_id, receipt_json)
        VALUES ('owner-1', 'k-create-1', '%s', 'doc-root', '{"id":"doc-root"}'::jsonb);

        INSERT INTO knowledge_content_edits (owner_id, document_id, operation_id, request_hash, digest, result_json, created_at)
        VALUES ('owner-1', 'doc-root', 'k-edit-1', '%s', '%s', '{"revision":2}'::jsonb, now());

        INSERT INTO exchange_import_operations (owner_id, operation_id, payload)
        VALUES
            ('owner-1', 'k-imp-1', '{"state":"uploading","digest":"%s"}'::jsonb),
            ('owner-1', 'k-imp-2', '{"state":"completed","digest":"%s"}'::jsonb);

        -- 收集箱与发布模块
        INSERT INTO captures (id, owner_id, kind, raw_text, title, revision, created_at, updated_at)
        VALUES ('cap-1', 'owner-1', 'note', '收集卡片正文', '收集标题', 1, now(), now());

        INSERT INTO capture_entries (id, owner_id, capture_id, body, created_at, updated_at)
        VALUES ('cap-entry-1', 'owner-1', 'cap-1', '追记内容', now(), now());

        INSERT INTO publishing_sites (id, owner_id, site_key, revision, draft)
        VALUES ('site-1', 'owner-1', 'donts-blog', 1, '{"title":"技术博客"}'::jsonb);

        INSERT INTO publishing_posts (id, owner_id, site_id, source_document_id, revision, metadata, fixed_slug, published_at)
        VALUES ('post-1', 'owner-1', 'site-1', 'doc-root', 1, '{"title":"Hello"}'::jsonb, 'hello', now());

        INSERT INTO publishing_versions (id, owner_id, site_id, post_id, version, snapshot, search_text, published_at)
        VALUES ('pver-1', 'owner-1', 'site-1', 'post-1', 1, '{"title":"Hello"}'::jsonb, 'Hello', now());

        -- Agent 技能、工具服务、模型提供方与模型版本（含孤儿历史版本）
        INSERT INTO agent_skills (
            id, owner_id, name, description, skill_md, enabled, source_kind, revision,
            file_manifest, bundle_asset_id, bundle_sha256, bundle_size
        ) VALUES (
            'skill-1', 'owner-1', 'diagram-design', '图表设计', '# Diagram', true, 'upload_zip', 1,
            '["SKILL.md"]'::jsonb, 'asset-1', '%s', 128
        );

        INSERT INTO agent_skill_preferences (owner_id, skill_id, enabled)
        VALUES
            ('owner-1', 'skill-1', true),
            ('owner-1', 'builtin:alpha', false);

        INSERT INTO agent_tool_service_settings (owner_id, provider, revision)
        VALUES ('owner-1', 'tavily', 1), ('owner-1', 'e2b', 1);

        INSERT INTO agent_tool_service_versions (id, owner_id, provider, revision, enabled, credential, template_id)
        VALUES
            ('tsv-e2b', 'owner-1', 'e2b', 1, true, 'enc-e2b', 'tpl-v4'),
            ('tsv-tavily', 'owner-1', 'tavily', 1, true, 'enc-tavily', NULL);

        INSERT INTO agent_model_providers (id, owner_id, name, current_version_id, revision, archived)
        VALUES ('prov-1', 'owner-1', 'OpenAI', 'pv-1', 1, false);

        INSERT INTO agent_model_provider_versions (id, owner_id, provider_id, api_style, base_url, credential, credential_binding, use_proxy)
        VALUES ('pv-1', 'owner-1', 'prov-1', 'responses', 'https://api.openai.com/v1', 'enc-cred', 'prov-1', false);

        INSERT INTO agent_model_configuration_versions (id, owner_id, revision, model_name, enabled, reasoning_summary, provider_version_id)
        VALUES
            ('cfg-linked', 'owner-1', 1, 'gpt-5', true, true, 'pv-1'),
            ('cfg-orphan', 'owner-1', 2, 'gpt-legacy', false, false, 'pv-1');

        INSERT INTO agent_model_profiles (id, owner_id, revision, name, current_version_id, archived, provider_id)
        VALUES ('prof-1', 'owner-1', 1, 'GPT-5', 'cfg-linked', false, 'prov-1');

        INSERT INTO agent_model_profile_versions (profile_id, owner_id, version_id, profile_revision, options, supported_efforts, supports_vision)
        VALUES ('prof-1', 'owner-1', 'cfg-linked', 1, '{"maxOutputTokens":4096}'::jsonb, '["low","high"]'::jsonb, true);

        INSERT INTO agent_model_catalogs (owner_id, revision, default_source, default_profile_id)
        VALUES ('owner-1', 2, 'personal', 'prof-1');

        INSERT INTO agent_model_catalog_cursors (id, owner_id, revision, after_profile_id, expires_at)
        VALUES
            ('cur-live', 'owner-1', 2, 'prof-1', clock_timestamp() + interval '20 minutes'),
            ('cur-expired', 'owner-1', 2, 'prof-1', clock_timestamp() - interval '10 minutes');

        -- 账号级配置（覆盖 0-revision 边界）
        INSERT INTO agent_approval_settings (owner_id, default_mode, revision)
        VALUES ('owner-1', 'bypass', 2), ('owner-2', 'default', 0);

        INSERT INTO agent_execution_settings (owner_id, revision, requested)
        VALUES ('owner-1', 0, '{"modelRequests":15,"toolCalls":40,"activeMillis":180000}'::jsonb);

        INSERT INTO agent_memory_settings (owner_id, enabled, revision, evidence_after, evidence_message_id)
        VALUES ('owner-1', true, 3, now() - interval '1 day', 'msg-1');

        INSERT INTO agent_embedding_settings (owner_id, enabled, provider_id, model_name, dimensions, revision)
        VALUES ('owner-1', true, 'prov-1', 'text-embedding-3-large', 3072, 1);

        -- 会话、模型选型（非空 + 显式 null）、消息、任务、运行、提案与全部 9 张幂等操作表（含 1 条孤儿）
        INSERT INTO agent_conversations (id, owner_id, operation_id, title, reasoning_effort)
        VALUES
            ('conv-1', 'owner-1', 'conv-op-1', '主会话', 'high'),
            ('conv-2', 'owner-1', 'conv-op-2', '清空选型会话', NULL);

        INSERT INTO agent_conversation_model_selections (conversation_id, owner_id, revision, selection)
        VALUES
            ('conv-1', 'owner-1', 3, '{"source":"personal","profileId":"prof-1"}'::jsonb),
            ('conv-2', 'owner-1', 2, 'null'::jsonb);

        INSERT INTO agent_conversation_messages (
            id, conversation_id, owner_id, operation_id, role, kind, content, action, request_fingerprint, created_at
        ) VALUES
            ('msg-1', 'conv-1', 'owner-1', 'task-op-1', 'user', 'user_input', '用中文回答所有问题', 'new_task', '%s', clock_timestamp() - interval '2 minutes'),
            ('msg-2', 'conv-2', 'owner-1', 'task-op-2', 'user', 'user_input', '定时整理笔记', 'new_task', '%s', clock_timestamp() - interval '2 minutes');

        INSERT INTO agent_tasks (
            id, conversation_id, owner_id, operation_id, session_digest, goal, status,
            model_id, model_version, original_goal, budget_epoch, trigger_message_id
        ) VALUES
            ('task-1', 'conv-1', 'owner-1', 'task-op-1', '%s', '分析架构方案', 'completed', 'prof-1', 'cfg-linked', '分析架构方案', 2, 'msg-1'),
            ('task-2', 'conv-2', 'owner-1', 'task-op-2', '%s', '定时整理笔记', 'completed', 'prof-1', 'cfg-linked', '定时整理笔记', 1, 'msg-2');

        UPDATE agent_conversation_messages SET linked_task_id='task-1', target_task_id='task-1', target_goal_revision=1 WHERE id='msg-1';
        UPDATE agent_conversation_messages SET linked_task_id='task-2', target_task_id='task-2', target_goal_revision=1 WHERE id='msg-2';

        INSERT INTO agent_runs (id, task_id, fencing, goal_revision, budget_epoch, status, lease_until)
        VALUES
            ('run-1', 'task-1', 1, 1, 2, 'completed', clock_timestamp() + interval '5 minutes'),
            ('run-2', 'task-2', 1, 1, 1, 'completed', clock_timestamp() + interval '5 minutes');

        INSERT INTO agent_proposals (id, task_id, owner_id, run_id, goal_revision, call_id, kind, target_id, base_revision, summary, digest, status, body)
        VALUES ('prop-1', 'task-1', 'owner-1', 'run-1', 1, 'call-p1', 'document_create', 'doc-root', 0, 'summary', 'prop-digest', 'pending', '{}');

        INSERT INTO agent_operations (owner_id, operation_id, proposal_id, action, digest)
        VALUES ('owner-1', 'op-approval', 'prop-1', 'confirm', 'prop-digest');
        INSERT INTO agent_approval_settings_operations (owner_id, operation_id, request_fingerprint, receipt)
        VALUES
            ('owner-1', 'op-app-set', 'fp-1', '{"defaultMode":"bypass"}'::jsonb),
            ('orphan', 'op-orphan', 'fp-orphan', '{"orphan":true}'::jsonb);
        INSERT INTO agent_conversation_model_operations (conversation_id, owner_id, operation_id, receipt)
        VALUES ('conv-1', 'owner-1', 'op-conv-model', '{"revision":3}'::jsonb);
        INSERT INTO agent_embedding_operations (owner_id, operation_id, fingerprint, receipt)
        VALUES ('owner-1', 'op-embed', 'fp-embed', '{"enabled":true}'::jsonb);
        INSERT INTO agent_execution_settings_operations (owner_id, operation_id, receipt)
        VALUES ('owner-1', 'op-exec', '{"revision":0}'::jsonb);
        INSERT INTO agent_memory_operations (owner_id, operation_id, fingerprint, result)
        VALUES ('owner-1', 'op-mem', 'fp-mem', '{"id":"mem-active"}'::jsonb);
        INSERT INTO agent_model_profile_operations (owner_id, operation_id, receipt)
        VALUES ('owner-1', 'op-prof', '{"id":"prof-1"}'::jsonb);
        INSERT INTO agent_model_provider_operations (owner_id, operation_id, request_hash, receipt)
        VALUES ('owner-1', 'op-prov', 'hash-prov', '{"id":"prov-1"}'::jsonb);
        INSERT INTO agent_tool_service_operations (owner_id, provider, operation_id, receipt)
        VALUES ('owner-1', 'tavily', 'op-ts', '{"provider":"tavily"}'::jsonb);

        -- 模型调用绑定与预扣（成对 + 仅绑定 + 仅预扣）
        INSERT INTO agent_model_request_bindings (request_id, owner_id, task_id, run_id, selection_revision, binding, created_at)
        VALUES
            ('call-paired', 'owner-1', 'task-1', 'run-1', 3, '{"model":{"id":"prof-1","name":"gpt-5","version":"cfg-linked"}}'::jsonb, clock_timestamp() - interval '1 minute'),
            ('call-bind-only', 'owner-1', 'task-1', 'run-1', 3, '{"model":{"id":"prof-1","name":"gpt-5-unbound"}}'::jsonb, clock_timestamp() - interval '30 seconds');

        INSERT INTO agent_model_reservations (operation_id, owner_id, task_id, run_id, budget_epoch, reserved_output, charged_output, settled, input_tokens, cached_tokens)
        VALUES
            ('call-paired', 'owner-1', 'task-1', 'run-1', 2, 1000, 120, true, 500, 200),
            ('call-res-only', 'owner-1', 'task-2', 'run-2', 1, 800, 88, true, 999, 50);

        -- MCP 连接、业务授权、保留的 agent_task_mcp_business_access 与 OAuth 状态（有效 + 已过期）
        INSERT INTO agent_mcp_connections (id, owner_id, name, profile, fingerprint, endpoint, auth_mode)
        VALUES
            ('mcp-1', 'owner-1', 'GitHub Live', 'github', 'fp-1', 'https://mcp.example/1', 'oauth'),
            ('mcp-2', 'owner-1', 'GitHub Expired', 'github', 'fp-2', 'https://mcp.example/2', 'oauth');

        INSERT INTO agent_mcp_business_grants (id, owner_id, connection_id, resource, catalog_hash, tools)
        VALUES ('grant-1', 'owner-1', 'mcp-1', 'repo:donts/kb', '%s', '["list_issues"]'::jsonb);

        INSERT INTO agent_task_mcp_business_access (task_id, owner_id, goal_revision, connection_id, grant_id, tool_name, catalog_hash)
        VALUES ('task-1', 'owner-1', 1, 'mcp-1', 'grant-1', 'list_issues', '%s');

        INSERT INTO agent_mcp_oauth_states (state_hash, owner_id, connection_id, session_digest, revision, issuer, token_endpoint, verifier_ciphertext, expires_at)
        VALUES
            ('%s', 'owner-1', 'mcp-1', 'sess-1', 2, 'https://issuer.example', 'https://issuer.example/token', 'cipher-1', clock_timestamp() + interval '10 minutes'),
            ('%s', 'owner-1', 'mcp-2', 'sess-2', 2, 'https://issuer.example', 'https://issuer.example/token', 'cipher-2', clock_timestamp() - interval '10 minutes');

        -- 任务 5 张旁路表、2 张轮次表、5 张工具调用表
        INSERT INTO agent_schedules (id, owner_id, conversation_id, created_by_task_id, session_digest, instruction, type, cron, time_zone, status, next_run_at)
        VALUES ('sched-1', 'owner-1', 'conv-1', 'task-1', '%s', '每日整理笔记', 'cron', '0 9 * * *', 'Asia/Shanghai', 'active', now() + interval '1 day');

        INSERT INTO agent_schedule_occurrences (task_id, schedule_id, scheduled_for)
        VALUES ('task-2', 'sched-1', '2026-06-01T01:00:00Z');

        INSERT INTO agent_task_capabilities (task_id, owner_id, snapshot)
        VALUES ('task-1', 'owner-1', '{"schemaVersion":2,"toolNames":["search"]}'::jsonb);

        INSERT INTO agent_execution_policies (task_id, owner_id, budget_epoch, snapshot)
        VALUES
            ('task-1', 'owner-1', 1, '{"budgetEpoch":1,"limits":{"modelRequests":20,"toolCalls":40,"activeMillis":120000}}'::jsonb),
            ('task-1', 'owner-1', 2, '{"budgetEpoch":2,"limits":{"modelRequests":55,"toolCalls":99,"activeMillis":450000}}'::jsonb);

        INSERT INTO agent_task_sandbox (task_id, owner_id, options, template_id, activated)
        VALUES ('task-1', 'owner-1', '{"inputAssetIds":["asset-1"]}'::jsonb, 'tpl-v4', true);

        INSERT INTO agent_task_tool_services (task_id, owner_id, provider, version_id)
        VALUES
            ('task-1', 'owner-1', 'e2b', 'tsv-e2b'),
            ('task-1', 'owner-1', 'tavily', 'tsv-tavily');

        INSERT INTO agent_task_context_snapshots (owner_id, task_id, goal_revision, snapshot)
        VALUES
            ('owner-1', 'task-1', 1, '{"workingSet":{"refs":[]}}'::jsonb),
            ('owner-1', 'task-1', 2, '{"workingSet":{"refs":["r2"]}}'::jsonb);

        INSERT INTO agent_task_results (task_id, goal_revision, kind, body, completion_check)
        VALUES
            ('task-1', 1, 'answer', 'paired-answer', '{"policy":"v2"}'::jsonb),
            ('task-2', 1, 'answer', 'result-only', '{"policy":"v2"}'::jsonb);

        INSERT INTO agent_tool_attempts (id, task_id, owner_id, run_id, goal_revision, call_id, tool_name, input_hash, charged)
        VALUES
            ('att-1', 'task-1', 'owner-1', 'run-1', 1, '%s', '%s', '%s', true),
            ('att-2', 'task-1', 'owner-1', 'run-1', 1, '%s', '%s', '%s', false);

        INSERT INTO agent_schedule_calls (task_id, goal_revision, call_id, fingerprint, result)
        VALUES ('task-1', 1, '%s', '%s', '{"ok":true}'::jsonb);

        INSERT INTO agent_delegation_calls (parent_task_id, owner_id, goal_revision, call_id, fingerprint, child_ids)
        VALUES ('task-1', 'owner-1', 1, '%s', '%s', '["child-1"]'::jsonb);

        INSERT INTO agent_mcp_calls (id, task_id, run_id, owner_id, goal_revision, call_id, connection_id, tool_name, status, input_hash, result_hash)
        VALUES ('mcall-1', 'task-1', 'run-1', 'owner-1', 1, '%s', 'mcp-1', '%s', 'succeeded', '%s', '%s');

        INSERT INTO agent_sandbox_runs (id, owner_id, task_id, agent_run_id, operation_id, status, deadline, revision, payload, conversation_id, allow_internet)
        VALUES ('srun-1', 'owner-1', 'task-1', 'run-1', 'srun-op-1', 'running', clock_timestamp() + interval '5 minutes', 1, '{}'::jsonb, 'conv-1', false);

        INSERT INTO agent_sandbox_commands (task_id, owner_id, goal_revision, call_id, sandbox_run_id, input_hash, state, payload)
        VALUES ('task-1', 'owner-1', 1, '%s', 'srun-1', '%s', 'succeeded', '{"exitCode":0}'::jsonb);

        -- 流式输出、长期记忆（active/revoked + V3/旧版观察）、3072 维向量与委派子步骤
        INSERT INTO agent_stream_messages (id, owner_id, task_id, goal_revision, ordinal, content)
        VALUES ('smsg-1', 'owner-1', 'task-1', 1, 1, '流式完整回复');

        INSERT INTO agent_stream_batches (id, task_id, owner_id, run_id, goal_revision, ordinal, input_sha256)
        VALUES
            ('batch-1', 'task-1', 'owner-1', 'run-1', 1, 1, '%s'),
            ('batch-2', 'task-1', 'owner-1', 'run-1', 1, 2, '%s');

        INSERT INTO agent_stream_segments (batch_id, part_ordinal, message_id, kind, content)
        VALUES ('batch-1', 0, 'smsg-1', 'text', '流式');

        INSERT INTO agent_memories (id, owner_id, content, source_conversation_id, source_task_id, preference_key, preference_topic, scope, revoked_at)
        VALUES
            ('mem-active', 'owner-1', '中文技术笔记保持克制客观语气。', 'conv-1', 'task-1', '%s', '写作风格', 'knowledge', NULL),
            ('mem-revoked', 'owner-1', '', 'conv-1', NULL, '%s', NULL, NULL, now());

        INSERT INTO agent_preference_observations (owner_id, preference_key, assertion_hash, task_id, source_message_id, preference_topic, scope, assertion, quote_start, quote_length)
        VALUES
            ('owner-1', '%s', '%s', 'task-1', 'msg-1', '周报格式', '周报', '周报先写结论。', NULL, NULL),
            ('owner-1', '%s', '%s', 'task-1', 'msg-1', '旧版语言', '全局', NULL, 1, 5);

        INSERT INTO agent_memory_reviews (message_id, owner_id, source_created_at)
        VALUES ('msg-1', 'owner-1', now());

        INSERT INTO agent_memory_embeddings (memory_id, owner_id, content_hash, embedding_fingerprint, embedding_dim, embedding)
        VALUES ('mem-active', 'owner-1', '%s', '%s', 3072, '%s'::vector);

        INSERT INTO agent_episode_embeddings (task_id, owner_id, conversation_id, content_hash, embedding_fingerprint, embedding_dim, embedding, task_updated_at)
        VALUES ('task-1', 'owner-1', 'conv-1', '%s', '%s', 3072, '%s'::vector, now());

        INSERT INTO agent_delegated_tasks (id, parent_task_id, owner_id, goal_revision, run_id, ordinal, fingerprint, goal, status)
        VALUES ('child-1', 'task-1', 'owner-1', 1, 'run-1', 1, '%s', '子调研', 'succeeded');

        INSERT INTO agent_delegated_task_steps (id, delegated_task_id, parent_task_id, owner_id, step_no, kind, status, title, duration_ms)
        VALUES
            ('step-3', 'child-1', 'task-1', 'owner-1', 3, 'error', 'failed', '第三步', 30),
            ('step-1', 'child-1', 'task-1', 'owner-1', 1, 'thinking', 'completed', '第一步', 10),
            ('step-2', 'child-1', 'task-1', 'owner-1', 2, 'tool_call', 'completed', '第二步', 20);

        COMMIT;
        """
            .formatted(
                shaA, // asset
                shaA, // ephemeral object
                shaA, // k-create
                shaA,
                shaB, // k-edit
                shaB,
                shaB, // exchange_import
                shaA, // agent_skills
                shaA,
                shaB, // messages
                shaA,
                shaB, // tasks
                shaB, // mcp grant
                shaB, // mcp business access
                "1".repeat(64),
                "2".repeat(64), // mcp oauth
                shaA, // schedule
                longCallId,
                longToolName,
                shaA, // att-1
                longCallId,
                longToolName,
                shaA, // att-2
                longCallId,
                shaA, // schedule_calls
                longCallId,
                shaA, // delegation_calls
                longCallId,
                longToolName,
                shaA,
                shaB, // mcp_calls
                longCallId,
                shaA, // sandbox_commands
                shaA,
                shaB, // stream_batches
                shaA,
                shaB, // agent_memories
                shaC,
                shaA, // obs v3
                shaD,
                shaB, // obs legacy
                shaA,
                shaB,
                vector3072, // memory_embeddings 3072
                shaA,
                shaB,
                vector3072, // episode_embeddings 3072
                shaA // delegated_tasks
                );

    executeMultiStatementSql(conn, seedSql);
  }

  private void verifyAgentSkillsBundleConstraint(Connection conn) throws SQLException {
    boolean previousAutoCommit = conn.getAutoCommit();
    conn.setAutoCommit(false);
    try (Statement st = conn.createStatement()) {
      // 合法：0 附带文件技能允许 bundle_asset_id/bundle_sha256/bundle_size 全为 NULL
      st.execute(
          "INSERT INTO public.agent_skills("
              + "id, owner_id, name, description, skill_md, enabled, source_kind, revision, "
              + "file_manifest, bundle_asset_id, bundle_sha256, bundle_size"
              + ") VALUES("
              + "'skill-null-probe', 'owner-1', 'null-bundle-probe', '纯 SKILL.md', '# Body', "
              + "true, 'manual', 1, '[]'::jsonb, NULL, NULL, NULL)");

      // 非法 1：file_manifest 非空但 bundle_* 为 NULL -> 必须被 agent_skills_bundle_consistency_check 拒绝
      st.execute("SAVEPOINT sp_nonempty_null");
      assertThatThrownBy(
              () ->
                  st.execute(
                      "INSERT INTO public.agent_skills("
                          + "id, owner_id, name, description, skill_md, enabled, source_kind, revision, "
                          + "file_manifest, bundle_asset_id, bundle_sha256, bundle_size"
                          + ") VALUES("
                          + "'skill-bad-1', 'owner-1', 'bad-bundle-1', '非法', '# Body', "
                          + "true, 'manual', 1, '[{\"path\":\"a.md\",\"size\":1,\"sha256\":\""
                          + "a".repeat(64)
                          + "\"}]'::jsonb, NULL, NULL, NULL)"))
          .isInstanceOf(SQLException.class)
          .hasMessageContaining("agent_skills_bundle_consistency_check");
      st.execute("ROLLBACK TO SAVEPOINT sp_nonempty_null");

      // 非法 2：bundle_* 仅部分非 NULL -> 必须被 agent_skills_bundle_consistency_check 拒绝
      st.execute("SAVEPOINT sp_partial_null");
      assertThatThrownBy(
              () ->
                  st.execute(
                      "INSERT INTO public.agent_skills("
                          + "id, owner_id, name, description, skill_md, enabled, source_kind, revision, "
                          + "file_manifest, bundle_asset_id, bundle_sha256, bundle_size"
                          + ") VALUES("
                          + "'skill-bad-2', 'owner-1', 'bad-bundle-2', '非法', '# Body', "
                          + "true, 'manual', 1, '[]'::jsonb, 'asset-1', NULL, NULL)"))
          .isInstanceOf(SQLException.class)
          .hasMessageContaining("agent_skills_bundle_consistency_check");
      st.execute("ROLLBACK TO SAVEPOINT sp_partial_null");
    } finally {
      conn.rollback();
      conn.setAutoCommit(previousAutoCommit);
    }
  }

  private void createNonSuperuserRole() throws SQLException {
    try (Connection admin =
            openConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement st = admin.createStatement()) {
      st.execute(
          "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '"
              + APP_ROLE
              + "') THEN CREATE ROLE "
              + APP_ROLE
              + " LOGIN PASSWORD '"
              + APP_PASSWORD
              + "'; END IF; END $$;");
    }
  }

  private void createPreProvisionedDatabase(String dbName) throws SQLException {
    try (Connection admin =
            openConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement st = admin.createStatement()) {
      st.execute("CREATE DATABASE " + dbName + " OWNER " + APP_ROLE);
    }
    try (Connection dbAdmin =
            openConnection(jdbcUrlFor(dbName), POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement st = dbAdmin.createStatement()) {
      st.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public");
      st.execute("CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public");
      st.execute("GRANT ALL ON SCHEMA public TO " + APP_ROLE);
    }
  }

  private String jdbcUrlFor(String dbName) {
    return String.format(
        "jdbc:postgresql://%s:%d/%s", POSTGRES.getHost(), POSTGRES.getFirstMappedPort(), dbName);
  }

  private Connection openConnection(String jdbcUrl, String user, String password)
      throws SQLException {
    return DriverManager.getConnection(jdbcUrl, user, password);
  }

  private Flyway configureFlyway(
      String jdbcUrl, String user, String password, String target, String... locations) {
    var config =
        Flyway.configure()
            .dataSource(jdbcUrl, user, password)
            .cleanDisabled(true)
            .locations(locations);
    if (target != null) {
      config.target(target);
    }
    return config.load();
  }

  private Path resolveCutoverScript() {
    List<Path> candidates =
        List.of(
            Path.of("../scripts/prod_cutover_v4_schema_consolidation.sql"),
            Path.of("backend/scripts/prod_cutover_v4_schema_consolidation.sql"),
            Path.of("scripts/prod_cutover_v4_schema_consolidation.sql"));
    for (Path candidate : candidates) {
      if (Files.isRegularFile(candidate)) {
        return candidate.toAbsolutePath().normalize();
      }
    }
    throw new IllegalStateException(
        "Cannot locate backend/scripts/prod_cutover_v4_schema_consolidation.sql");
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

  private String querySingleString(Connection conn, String sql) throws SQLException {
    try (Statement st = conn.createStatement();
        ResultSet rs = st.executeQuery(sql)) {
      assertThat(rs.next()).isTrue();
      String value = rs.getString(1);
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

  private List<String> normalizePgSyntax(List<String> defs) {
    // 消除 PostgreSQL pg_dump 往返后在 ARRAY 类型转换与多余括号上的纯语法展示差异
    return defs.stream()
        .map(
            def ->
                def.replaceAll("\\(('[^']*')::character varying\\)::text", "$1::character varying")
                    .replaceAll("\\(ARRAY\\[([^\\]]+)\\]\\)::text\\[\\]", "ARRAY[$1]")
                    .replace(
                        "CHECK ((((char_length(instruction) >= 1) AND (char_length(instruction) <="
                            + " 18000)) AND (octet_length(instruction) <= 65536)))",
                        "CHECK (((char_length(instruction) >= 1) AND (char_length(instruction) <="
                            + " 18000) AND (octet_length(instruction) <= 65536)))"))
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
                   COALESCE(column_default, '') || ':' || COALESCE(generation_expression, '')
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
