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
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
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
  void consolidatedV1SchemaDropsFourStreamMemoryDelegationTablesAndInstallsPartialIndexes() {
    for (String legacy : DROPPED_LEGACY_TABLES) {
      assertThat(jdbc.queryForObject("SELECT to_regclass('public." + legacy + "')", String.class))
          .as("旧表 %s 应在整合基线中移除", legacy)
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

    // 6. V3 无外键保护：删除来源消息不会级联删除已转正的 active 记忆
    jdbc.update("DELETE FROM agent_conversation_messages WHERE id=?", msg1.id());
    assertThat(personalMemoryStore.list(owner))
        .singleElement()
        .extracting(m -> m.id())
        .isEqualTo(activeId);

    // 7. 撤回 active -> status='revoked' 且向量被清理、检索返回空；过期 pending 连同其向量行一并被 pruneObservations 清理
    var revoked = personalMemoryStore.revoke(owner, op(), activeId, 1L);
    assertThat(revoked.revokedAt()).isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT status FROM agent_memories WHERE id=?", String.class, activeId))
        .isEqualTo("revoked");
    assertThat(memoryEmbeddingMapper.deleteRevokedMemoryEmbeddings()).isEqualTo(1);
    assertThat(hybridMemorySearchMapper.searchDenseMemories(owner, "fp1", 768, vec, 0.5, 5))
        .isEmpty();

    String pruneKey = ContentDigests.sha256("[\"过期观察\",\"全局\"]");
    MemoryEvidenceSource pruneSrc =
        new MemoryEvidenceSource(
            op(), "九十天前的过期观察。", Instant.now(), true, owner, conv.id(), task2.id(), true);
    personalMemoryMapper.recordEvidence(
        pruneSrc, pruneKey, ContentDigests.sha256("prune"), "过期观察", "全局", "过期观察断言。", null);
    String expiredPendingId =
        jdbc.queryForObject(
            "SELECT id FROM agent_memories WHERE owner_id=? AND status='pending' AND preference_key=?",
            String.class,
            owner,
            pruneKey);
    jdbc.update(
        "INSERT INTO agent_memory_embeddings(memory_id, owner_id, content_hash, embedding_fingerprint, embedding_dim, embedding) "
            + "VALUES(?, ?, ?, 'fp1', 768, ?::vector)",
        expiredPendingId,
        owner,
        "b".repeat(64),
        vec);
    jdbc.update(
        "UPDATE agent_memories SET evidence_at=clock_timestamp()-interval '91 days', created_at=clock_timestamp()-interval '91 days' "
            + "WHERE owner_id=? AND status='pending' AND preference_key=?",
        owner,
        pruneKey);
    memoryReviewMapper.pruneObservations();
    assertThat(personalMemoryMapper.evidenceCount(owner)).isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_embeddings WHERE memory_id=?",
                Integer.class,
                expiredPendingId))
        .isZero();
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
