package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskDetailView;
import com.donts.backend.agent.application.task.dto.DeltaPart;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.persistence.embedding.EmbeddingUpsert;
import com.donts.backend.agent.infrastructure.persistence.embedding.MemoryEmbeddingMapper;
import com.donts.backend.agent.infrastructure.persistence.memory.HybridMemorySearchMapper;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryEvidenceSource;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewMapper;
import com.donts.backend.agent.infrastructure.persistence.memory.PersonalMemoryMapper;
import com.donts.backend.agent.infrastructure.persistence.memory.PreferenceReviewMapper;
import com.donts.backend.agent.infrastructure.persistence.task.DelegatedTaskStepRow;
import com.donts.backend.agent.infrastructure.persistence.task.StreamBatchReceipt;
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
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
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
 * 批次 5（V9）专项验收测试：
 * 验证 4 张旧表无损迁移与移除（{@code agent_stream_segments}、{@code agent_stream_batches}、
 * {@code agent_preference_observations}、{@code agent_delegated_task_steps}），
 * 流批次经统一幂等表去重与 {@code agent_runs.last_stream_ordinal} 单调递增，
 * 记忆 {@code pending -> active -> revoked} 状态机、{@code ON DELETE SET NULL} 保护与向量索引隔离，
 * 以及委派子任务内联 {@code steps jsonb} 顺序读写、完成/取消闭合与材料关联。
 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentStreamAndMemoryConsolidationIT {
  private static final List<String> DROPPED_LEGACY_TABLES =
      List.of(
          "agent_stream_segments",
          "agent_stream_batches",
          "agent_preference_observations",
          "agent_delegated_task_steps");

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
  @Autowired ConversationStore conversationStore;
  @Autowired TaskStore taskStore;
  @Autowired TaskStreamStore taskStreamStore;
  @Autowired PersonalMemoryStore personalMemoryStore;
  @Autowired PersonalMemoryMapper personalMemoryMapper;
  @Autowired PreferenceReviewMapper preferenceReviewMapper;
  @Autowired MemoryReviewMapper memoryReviewMapper;
  @Autowired MemoryEmbeddingMapper memoryEmbeddingMapper;
  @Autowired HybridMemorySearchMapper hybridMemorySearchMapper;
  @Autowired DelegatedTaskStore delegatedTaskStore;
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
  void v9MigratesFourTablesLosslesslyBackfillsOrdinalsPreservesLegacyQuoteAndDropsTables()
      throws Exception {
    for (String legacy : DROPPED_LEGACY_TABLES) {
      assertThat(jdbc.queryForObject("SELECT to_regclass('public." + legacy + "')", String.class))
          .as("旧表 %s 应在 V9 后移除", legacy)
          .isNull();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_memories_active_preference_key')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_memories_pending_preference_key')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_memories_pending_observed_idx')", String.class))
        .isNotNull();

    String migrationDb =
        "v9_parity_" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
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

    Flyway v8Flyway =
        Flyway.configure()
            .dataSource(migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .target("8")
            .load();
    assertThat(v8Flyway.migrate().migrationsExecuted).isEqualTo(8);

    String owner = op();
    String conv = op();
    String msg = op();
    String task = op();
    String run = op();
    String batch1 = op();
    String batch2 = op();
    String activeMem = op();
    String revokedMem = op();
    String child = op();
    String keyActive = "1".repeat(64);
    String keyRevoked = "2".repeat(64);
    String keyObsAssertion = "3".repeat(64);
    String keyObsLegacy = "4".repeat(64);
    String hash64 = "a".repeat(64);

    try (Connection conn =
            DriverManager.getConnection(
                migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement stmt = conn.createStatement()) {
      conn.setAutoCommit(false);
      stmt.execute(
          "INSERT INTO identity_accounts(id, username, password_hash) VALUES('"
              + owner
              + "', 'v9-owner', 'hash')");
      stmt.execute(
          "INSERT INTO agent_conversations(id, owner_id, operation_id, title) VALUES('"
              + conv
              + "', '"
              + owner
              + "', '"
              + op()
              + "', 'v9-conv')");
      stmt.execute(
          "INSERT INTO agent_conversation_messages(id, conversation_id, owner_id, operation_id, role, kind, content, action, request_fingerprint) VALUES('"
              + msg
              + "', '"
              + conv
              + "', '"
              + owner
              + "', '"
              + op()
              + "', 'user', 'user_input', '用中文回答所有问题', 'new_task', '"
              + hash64
              + "')");
      stmt.execute(
          "INSERT INTO agent_tasks(id, conversation_id, owner_id, operation_id, session_digest, goal, original_goal, model_id, model_version, status) VALUES('"
              + task
              + "', '"
              + conv
              + "', '"
              + owner
              + "', '"
              + op()
              + "', 'sess', 'goal', 'goal', 'm', 'v', 'completed')");
      stmt.execute(
          "INSERT INTO agent_runs(id, task_id, fencing, goal_revision, status, lease_until) VALUES('"
              + run
              + "', '"
              + task
              + "', 1, 1, 'completed', clock_timestamp() + interval '5 minutes')");

      // 1. 流式批次与纯写片段夹具
      stmt.execute(
          "INSERT INTO agent_stream_batches(id, task_id, owner_id, run_id, goal_revision, ordinal, input_sha256) VALUES('"
              + batch1
              + "', '"
              + task
              + "', '"
              + owner
              + "', '"
              + run
              + "', 1, 1, '"
              + hash64
              + "'), ('"
              + batch2
              + "', '"
              + task
              + "', '"
              + owner
              + "', '"
              + run
              + "', 1, 2, '"
              + "b".repeat(64)
              + "')");
      stmt.execute(
          "INSERT INTO agent_stream_segments(batch_id, part_ordinal, message_id, kind, content) VALUES('"
              + batch1
              + "', 0, NULL, 'thinking', 'step')");

      // 2. 长期记忆（active + revoked）与偏好观察（含 V3 assertion 及旧版 NULL assertion + quote_start/length）
      stmt.execute(
          "INSERT INTO agent_memories(id, owner_id, content, source_conversation_id, preference_key, preference_topic, scope, source_task_id, revoked_at) VALUES('"
              + activeMem
              + "', '"
              + owner
              + "', '始终用中文回复。', '"
              + conv
              + "', '"
              + keyActive
              + "', '语言偏好', '全局', '"
              + task
              + "', NULL), ('"
              + revokedMem
              + "', '"
              + owner
              + "', '', '"
              + conv
              + "', '"
              + keyRevoked
              + "', NULL, NULL, NULL, now())");
      stmt.execute(
          "INSERT INTO agent_preference_observations(owner_id, preference_key, assertion_hash, task_id, source_message_id, preference_topic, scope, assertion, quote_start, quote_length) VALUES('"
              + owner
              + "', '"
              + keyObsAssertion
              + "', '"
              + hash64
              + "', '"
              + task
              + "', '"
              + msg
              + "', '周报格式', '周报', '周报先写结论。', NULL, NULL), ('"
              + owner
              + "', '"
              + keyObsLegacy
              + "', '"
              + "b".repeat(64)
              + "', '"
              + task
              + "', '"
              + msg
              + "', '旧版语言', '全局', NULL, 1, 5)");

      // 3. 委派子任务与乱序插入的 3 个轨迹步骤
      stmt.execute(
          "INSERT INTO agent_delegated_tasks(id, parent_task_id, owner_id, goal_revision, run_id, ordinal, fingerprint, goal, status) VALUES('"
              + child
              + "', '"
              + task
              + "', '"
              + owner
              + "', 1, '"
              + run
              + "', 1, '"
              + hash64
              + "', '子调研', 'succeeded')");
      stmt.execute(
          "INSERT INTO agent_delegated_task_steps(id, delegated_task_id, parent_task_id, owner_id, step_no, kind, status, title, duration_ms) VALUES('"
              + op()
              + "', '"
              + child
              + "', '"
              + task
              + "', '"
              + owner
              + "', 3, 'error', 'failed', '第三步', 30), ('"
              + op()
              + "', '"
              + child
              + "', '"
              + task
              + "', '"
              + owner
              + "', 1, 'thinking', 'completed', '第一步', 10), ('"
              + op()
              + "', '"
              + child
              + "', '"
              + task
              + "', '"
              + owner
              + "', 2, 'tool_call', 'completed', '第二步', 20)");
      conn.commit();
    }

    Flyway v9Flyway =
        Flyway.configure()
            .dataSource(migrationUrl, POSTGRES.getUsername(), POSTGRES.getPassword())
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .target("9")
            .load();
    assertThat(v9Flyway.migrate().migrationsExecuted).isEqualTo(1);
    v9Flyway.validate();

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

      // 1. 核验 agent_runs.last_stream_ordinal 回填及 stream_batch 迁移
      try (ResultSet rs =
          stmt.executeQuery("SELECT last_stream_ordinal FROM agent_runs WHERE id='" + run + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getLong(1)).isEqualTo(2L);
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT operation_id, receipt::text, fingerprint FROM agent_idempotency_operations "
                  + "WHERE owner_id='"
                  + owner
                  + "' AND scope='stream_batch' AND scope_key='"
                  + run
                  + "' ORDER BY (receipt->>'ordinal')::bigint")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(batch1);
        assertThat(JsonUtils.fromJson(rs.getString(2), StreamBatchReceipt.class))
            .isEqualTo(new StreamBatchReceipt(task, 1L, 1L));
        assertThat(rs.getString(3)).isEqualTo(hash64);
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(batch2);
        assertThat(JsonUtils.fromJson(rs.getString(2), StreamBatchReceipt.class))
            .isEqualTo(new StreamBatchReceipt(task, 1L, 2L));
        assertThat(rs.next()).isFalse();
      }

      // 2. 核验 agent_memories 状态回填与观察迁移（含旧版 assertion IS NULL 回退 '' 与原句切片保留）
      try (ResultSet rs =
          stmt.executeQuery("SELECT status FROM agent_memories WHERE id='" + activeMem + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo("active");
      }
      try (ResultSet rs =
          stmt.executeQuery("SELECT status FROM agent_memories WHERE id='" + revokedMem + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo("revoked");
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT status, content, source_message_id FROM agent_memories WHERE owner_id='"
                  + owner
                  + "' AND preference_key='"
                  + keyObsAssertion
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo("pending");
        assertThat(rs.getString(2)).isEqualTo("周报先写结论。");
        assertThat(rs.getString(3)).isEqualTo(msg);
      }
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT status, content, quote_start, quote_length FROM agent_memories WHERE owner_id='"
                  + owner
                  + "' AND preference_key='"
                  + keyObsLegacy
                  + "'")) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo("pending");
        assertThat(rs.getString(2)).isEmpty();
        assertThat(rs.getInt(3)).isEqualTo(1);
        assertThat(rs.getInt(4)).isEqualTo(5);
      }

      // 3. 核验委派子步骤按 step_no 升序聚合进 steps jsonb
      try (ResultSet rs =
          stmt.executeQuery(
              "SELECT steps::text FROM agent_delegated_tasks WHERE id='" + child + "'")) {
        assertThat(rs.next()).isTrue();
        DelegatedTaskStepRow[] steps =
            JsonUtils.fromJson(rs.getString(1), DelegatedTaskStepRow[].class);
        assertThat(steps).hasSize(3);
        assertThat(List.of(steps))
            .extracting(DelegatedTaskStepRow::stepNo, DelegatedTaskStepRow::title)
            .containsExactly(
                org.assertj.core.groups.Tuple.tuple(1, "第一步"),
                org.assertj.core.groups.Tuple.tuple(2, "第二步"),
                org.assertj.core.groups.Tuple.tuple(3, "第三步"));
      }
    }
  }

  @Test
  void streamBatchesEnforceIdempotencyAndMonotonicLastStreamOrdinal() throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProviders, modelProfiles, owner);
    var conv = conversationStore.createConversation(session, op(), null);
    var task =
        taskStore.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conv.id())
                .operationId(op())
                .goal("stream batch idempotency")
                .build());
    RunLease lease = claimTask(task.id());

    assertThat(
            jdbc.queryForObject(
                "SELECT last_stream_ordinal FROM agent_runs WHERE id=?", Long.class, lease.runId()))
        .isZero();

    // 跳号 ordinal=2 拒绝并回滚
    assertThatThrownBy(
            () ->
                taskStreamStore.appendDeltas(
                    lease, new StreamDeltaBatch(op(), 2L, List.of(new DeltaPart("text", "skip")))))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);
    assertThat(
            jdbc.queryForObject(
                "SELECT last_stream_ordinal FROM agent_runs WHERE id=?", Long.class, lease.runId()))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_idempotency_operations WHERE scope='stream_batch' AND scope_key=?",
                Integer.class,
                lease.runId()))
        .isZero();

    // 正常提交 batch 1（混合 thinking + text）并重放幂等
    String batch1Id = op();
    StreamDeltaBatch batch1 =
        new StreamDeltaBatch(
            batch1Id, 1L, List.of(new DeltaPart("thinking", "先分析"), new DeltaPart("text", "第一段")));
    taskStreamStore.appendDeltas(lease, batch1);
    long seqAfterBatch1 = conversationStore.currentSequence(owner, conv.id());
    assertThat(
            jdbc.queryForObject(
                "SELECT last_stream_ordinal FROM agent_runs WHERE id=?", Long.class, lease.runId()))
        .isEqualTo(1L);

    taskStreamStore.appendDeltas(lease, batch1);
    assertThat(conversationStore.currentSequence(owner, conv.id())).isEqualTo(seqAfterBatch1);

    // 同 batchId 不同载荷冲突；新 batchId 重复 ordinal=1 冲突
    assertThatThrownBy(
            () ->
                taskStreamStore.appendDeltas(
                    lease,
                    new StreamDeltaBatch(batch1Id, 1L, List.of(new DeltaPart("text", "篡改")))))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);
    assertThatThrownBy(
            () ->
                taskStreamStore.appendDeltas(
                    lease, new StreamDeltaBatch(op(), 1L, List.of(new DeltaPart("text", "重号")))))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    // 提交 batch 2 推进 last_stream_ordinal 到 2
    taskStreamStore.appendDeltas(
        lease, new StreamDeltaBatch(op(), 2L, List.of(new DeltaPart("text", "第二段"))));
    assertThat(
            jdbc.queryForObject(
                "SELECT last_stream_ordinal FROM agent_runs WHERE id=?", Long.class, lease.runId()))
        .isEqualTo(2L);

    taskStore.finish(lease, null, null);
  }

  @Test
  void pendingObservationLifecycleUpsertConfirmRevokeOnDeleteSetNullAndEmbeddingIsolation()
      throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProviders, modelProfiles, owner);
    var conv = conversationStore.createConversation(session, op(), null);

    var msg1 =
        conversationStore.appendMessage(
            ConversationMessageCommand.builder()
                .ownerId(owner)
                .conversationId(conv.id())
                .operationId(op())
                .role(ConversationMessageRole.USER)
                .kind(ConversationMessageKind.USER_INPUT)
                .content("写周报先列结论再列细节。")
                .action(ConversationMessageAction.NEW_TASK)
                .requestFingerprint("a".repeat(64))
                .build());
    var task1 =
        taskStore.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conv.id())
                .operationId(op())
                .goal("task1")
                .build());
    var task2 =
        taskStore.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conv.id())
                .operationId(op())
                .goal("task2")
                .build());

    String key = ContentDigests.sha256("[\"周报格式\",\"周报\"]");
    Instant t1 = Instant.now().minusSeconds(60);
    Instant t2 = Instant.now().minusSeconds(30);
    MemoryEvidenceSource src1 =
        new MemoryEvidenceSource(
            msg1.id(), msg1.content(), t1, true, owner, conv.id(), task1.id(), true);
    MemoryEvidenceSource src2 =
        new MemoryEvidenceSource(
            msg1.id(), msg1.content(), t2, true, owner, conv.id(), task2.id(), true);

    // 1. OBSERVE 写入 pending，同 preference_key 覆盖 upsert（保持 1 行）
    personalMemoryMapper.recordEvidence(
        src1, key, ContentDigests.sha256("old"), "周报格式", "周报", "周报先列要点。", "先列结论");
    personalMemoryMapper.recordEvidence(
        src2, key, ContentDigests.sha256("new"), "周报格式", "周报", "周报先列结论。", "先列结论");
    assertThat(personalMemoryMapper.evidenceCount(owner)).isEqualTo(1);
    assertThat(preferenceReviewMapper.pending(owner))
        .singleElement()
        .satisfies(c -> assertThat(c.quote()).isEqualTo("周报先列结论。"));

    // 2. pending 行绝不出现在 active 列表或向量索引队列，也不可被 upsertMemoryEmbedding 写入
    assertThat(personalMemoryStore.list(owner)).isEmpty();
    assertThat(memoryEmbeddingMapper.countTotalMemories(owner)).isZero();
    assertThat(memoryEmbeddingMapper.findMemoriesNeedingEmbedding(owner, "fp1", 10)).isEmpty();
    String pendingId =
        jdbc.queryForObject(
            "SELECT id FROM agent_memories WHERE owner_id=? AND status='pending'",
            String.class,
            owner);
    assertThat(
            memoryEmbeddingMapper.upsertMemoryEmbedding(
                EmbeddingUpsert.MemoryWrite.builder()
                    .ownerId(owner)
                    .memoryId(pendingId)
                    .contentHash("a".repeat(64))
                    .embeddingFingerprint("fp1")
                    .embeddingDim(768)
                    .vectorLiteral(unitVector(768))
                    .sourceUpdatedAt(Instant.now())
                    .build()))
        .isZero();

    // 3. 兼容旧版空 content + quote_start/quote_length 切片回退
    String legacyKey = ContentDigests.sha256("[\"旧切片\",\"全局\"]");
    personalMemoryMapper.recordEvidence(
        src1, legacyKey, ContentDigests.sha256("legacy"), "旧切片", "全局", null, "先列结论");
    assertThat(preferenceReviewMapper.pending(owner))
        .anySatisfy(
            c -> {
              assertThat(c.key()).isEqualTo(legacyKey);
              assertThat(c.quote()).isEqualTo("先列结论");
            });

    // 4. 晋升为 active（与同 key pending 行短暂共存于独立部分唯一索引）并清理 pending
    String activeId = op();
    personalMemoryMapper.insertPreference(src2, activeId, "周报先列结论。", key, "周报格式", "周报");
    jdbc.update("UPDATE agent_memories SET source_message_id=? WHERE id=?", msg1.id(), activeId);
    personalMemoryMapper.clearPreferenceEvidence(owner, key);
    assertThat(personalMemoryStore.list(owner)).hasSize(1);
    assertThat(memoryEmbeddingMapper.countTotalMemories(owner)).isEqualTo(1);
    assertThat(memoryEmbeddingMapper.findMemoriesNeedingEmbedding(owner, "fp1", 10)).hasSize(1);

    // 5. 写入向量并核验混合检索仅命中 active 行
    String vec = unitVector(768);
    assertThat(
            memoryEmbeddingMapper.upsertMemoryEmbedding(
                EmbeddingUpsert.MemoryWrite.builder()
                    .ownerId(owner)
                    .memoryId(activeId)
                    .contentHash("a".repeat(64))
                    .embeddingFingerprint("fp1")
                    .embeddingDim(768)
                    .vectorLiteral(vec)
                    .sourceUpdatedAt(Instant.now().plusSeconds(1))
                    .build()))
        .isEqualTo(1);
    assertThat(hybridMemorySearchMapper.searchDenseMemories(owner, "fp1", 768, vec, 0.5, 5))
        .singleElement()
        .extracting(r -> r.id())
        .isEqualTo(activeId);

    // 6. ON DELETE SET NULL 保护：删除来源消息不会级联删除已转正的 active 记忆
    jdbc.update("DELETE FROM agent_conversation_messages WHERE id=?", msg1.id());
    assertThat(personalMemoryStore.list(owner))
        .singleElement()
        .extracting(m -> m.id())
        .isEqualTo(activeId);
    assertThat(
            jdbc.queryForObject(
                "SELECT source_message_id FROM agent_memories WHERE id=?", String.class, activeId))
        .isNull();

    // 7. 撤回 active -> status='revoked' 且向量被清理、检索返回空；过期 pending 可被 pruneObservations 清理
    var revoked = personalMemoryStore.revoke(owner, op(), activeId, 1L);
    assertThat(revoked.revokedAt()).isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT status FROM agent_memories WHERE id=?", String.class, activeId))
        .isEqualTo("revoked");
    assertThat(memoryEmbeddingMapper.deleteRevokedMemoryEmbeddings()).isEqualTo(1);
    assertThat(hybridMemorySearchMapper.searchDenseMemories(owner, "fp1", 768, vec, 0.5, 5))
        .isEmpty();

    jdbc.update(
        "UPDATE agent_memories SET evidence_at=clock_timestamp()-interval '91 days', created_at=clock_timestamp()-interval '91 days' "
            + "WHERE owner_id=? AND status='pending' AND preference_key=?",
        owner,
        legacyKey);
    memoryReviewMapper.pruneObservations();
    assertThat(personalMemoryMapper.evidenceCount(owner)).isZero();
  }

  @Test
  void delegatedTaskInlineStepsAppendFinishCloseCancelAndMaterialJoin() throws Exception {
    String owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProviders, modelProfiles, owner);
    var conv = conversationStore.createConversation(session, op(), null);
    var task =
        taskStore.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conv.id())
                .operationId(op())
                .goal("delegated inline steps")
                .build());
    RunLease lease = claimTask(task.id());

    // 写入一条冻结材料供步骤 materialId 关联查询
    String materialId = op();
    jdbc.update(
        "INSERT INTO agent_task_materials(id, task_id, owner_id, external_source, title, revision, sha256, characters, byte_size, body) "
            + "VALUES(?, ?, ?, 'url:https://example.com/arch', '架构规范', 1, ?, 10, 10, 'material-body')",
        materialId,
        lease.taskId(),
        owner,
        "a".repeat(64));

    var batch =
        delegatedTaskStore.start(
            lease,
            "call-del-1",
            List.of(
                new DelegatedAssignment("调研方案A", "背景A", "调研员"),
                new DelegatedAssignment("调研方案B", "背景B", "核查员")));
    assertThat(batch.tasks()).hasSize(2);
    String child1 = batch.tasks().get(0).id();
    String child2 = batch.tasks().get(1).id();

    var step1 =
        delegatedTaskStore.recordStepStart(
            lease, child1, "tool_call", "读取材料", "读取架构规范", "{\"handle\":\"m1\"}", "读取中");
    delegatedTaskStore.recordThinkingStep(lease, child1, "整理结论", "汇总要点", "分析正文", 150L);
    delegatedTaskStore.finishStep(
        lease, child1, step1.id(), "completed", "已读完", "预览片段", materialId, 120L, "分析中");
    delegatedTaskStore.recordStepStart(lease, child1, "tool_call", "收尾校验", "校验引用", "{}", "校验中");
    delegatedTaskStore.finish(lease, child1, "succeeded", "方案A完成");

    DelegatedTaskDetailView fullDetail =
        delegatedTaskStore.detail(owner, lease.taskId(), child1, 0);
    assertThat(fullDetail.steps()).hasSize(3);
    assertThat(fullDetail.steps().get(0).stepNo()).isEqualTo(1);
    assertThat(fullDetail.steps().get(0).status()).isEqualTo("completed");
    assertThat(fullDetail.steps().get(0).materialId()).isEqualTo(materialId);
    assertThat(fullDetail.steps().get(1).stepNo()).isEqualTo(2);
    assertThat(fullDetail.steps().get(1).kind()).isEqualTo("thinking");
    assertThat(fullDetail.steps().get(2).stepNo()).isEqualTo(3);
    assertThat(fullDetail.steps().get(2).status()).isEqualTo("failed");
    assertThat(fullDetail.materials())
        .singleElement()
        .satisfies(
            m -> {
              assertThat(m.id()).isEqualTo(materialId);
              assertThat(m.title()).isEqualTo("架构规范");
            });

    // afterStep 增量拉取仅返回 stepNo > 1 的步骤
    DelegatedTaskDetailView deltaDetail =
        delegatedTaskStore.detail(owner, lease.taskId(), child1, 1);
    assertThat(deltaDetail.steps()).extracting(s -> s.stepNo()).containsExactly(2, 3);

    // 单停 child2：自动将运行中步骤置为 cancelled 并追加取消步骤
    delegatedTaskStore.recordStepStart(lease, child2, "tool_call", "长耗时检索", "执行中", "{}", "检索中");
    var cancelled = delegatedTaskStore.cancel(owner, lease.taskId(), child2);
    assertThat(cancelled.status()).isEqualTo("cancelled");
    DelegatedTaskDetailView child2Detail =
        delegatedTaskStore.detail(owner, lease.taskId(), child2, 0);
    assertThat(child2Detail.steps()).hasSize(2);
    assertThat(child2Detail.steps().get(0).status()).isEqualTo("cancelled");
    assertThat(child2Detail.steps().get(1).kind()).isEqualTo("error");
    assertThat(child2Detail.steps().get(1).status()).isEqualTo("cancelled");

    taskStore.finish(lease, null, null);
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
    String username = "v9_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    return identity.initialize(username, "integration-only-password-2026").id();
  }

  private static String unitVector(int dim) {
    return "["
        + IntStream.range(0, dim).mapToObj(i -> i == 0 ? "1" : "0").collect(Collectors.joining(","))
        + "]";
  }

  private static String op() {
    return UUID.randomUUID().toString();
  }
}
