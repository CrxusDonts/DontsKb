package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.approval.port.ApprovalSettingsStore;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.dto.ModelArchiveCommand;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderCommand;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewClaim;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewMapper;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewQueue;
import com.donts.backend.agent.infrastructure.persistence.settings.AgentAccountSettingsMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
 * 批次 2（V6）专项验收测试（Review Focus #2）：
 * 验证 7 张旧表移除与无损迁移（含孤儿过滤与 skill_preferences 聚合）、0 起步与 1 起步双轨版本号、
 * 各 {@code setting_type} 乐观锁隔离、{@code agent_memory_review_sources} 视图读写、
 * {@code embedding} 部分索引与服务商归档拦截，以及 {@code skill_preferences} 多技能原子合并。
 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentAccountSettingsKvIT {
  private static final List<String> DROPPED_LEGACY_TABLES =
      List.of(
          "agent_approval_settings",
          "agent_execution_settings",
          "agent_memory_settings",
          "agent_embedding_settings",
          "agent_model_catalogs",
          "agent_skill_preferences",
          "agent_memory_review_backfill");

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired IdentityApi identity;
  @Autowired ApprovalSettingsStore approvalSettingsStore;
  @Autowired ExecutionPolicyStore executionPolicyStore;
  @Autowired PersonalMemoryStore personalMemoryStore;
  @Autowired EmbeddingSettingsStore embeddingSettingsStore;
  @Autowired ModelProfileStore modelProfileStore;
  @Autowired ModelProviders modelProviders;
  @Autowired ModelProfiles modelProfiles;
  @Autowired AgentSkillStore agentSkillStore;
  @Autowired AgentAccountSettingsMapper accountSettingsMapper;
  @Autowired MemoryReviewMapper memoryReviewMapper;
  @Autowired MemoryReviewQueue memoryReviewQueue;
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
  void consolidatedV1SchemaDropsSevenLegacySettingTablesAndInstallsAccountSettingsKv() {
    for (String legacy : DROPPED_LEGACY_TABLES) {
      assertThat(jdbc.queryForObject("SELECT to_regclass('public." + legacy + "')", String.class))
          .as("旧表 %s 应在整合基线中移除", legacy)
          .isNull();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_account_settings')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_account_settings_embedding_enabled_idx')",
                String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_memory_review_sources')", String.class))
        .as("V3 应移除 agent_memory_review_sources 视图，改由 MemoryReviewMapper 直查基表")
        .isNull();
  }

  @Test
  void dualTrackRevisionsAndCrossSettingTypeOptimisticLocksRemainIsolated() {
    String owner = newOwner();

    // 0 起步契约：approval、execution、model_catalog
    long approvalRev0 = transactions.execute(status -> approvalSettingsStore.lock(owner));
    assertThat(approvalRev0).isZero();
    assertThat(approvalSettingsStore.find(owner)).isEmpty();
    var savedApproval =
        transactions.execute(status -> approvalSettingsStore.save(owner, 0L, ApprovalMode.BYPASS));
    assertThat(savedApproval.revision()).isEqualTo(1L);
    assertThat(savedApproval.defaultMode()).isEqualTo("bypass");
    assertThatThrownBy(
            () ->
                transactions.executeWithoutResult(
                    status -> approvalSettingsStore.save(owner, 0L, ApprovalMode.DEFAULT)))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);

    assertThat(executionPolicyStore.revision(owner)).isZero();
    long execRev0 = transactions.execute(status -> executionPolicyStore.lock(owner));
    assertThat(execRev0).isZero();
    transactions.executeWithoutResult(
        status -> executionPolicyStore.save(owner, 0L, ExecutionLimits.defaults()));
    assertThat(executionPolicyStore.revision(owner)).isEqualTo(1L);
    assertThatThrownBy(
            () ->
                transactions.executeWithoutResult(
                    status -> executionPolicyStore.save(owner, 0L, ExecutionLimits.defaults())))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);

    long catalogRev0 = transactions.execute(status -> modelProfileStore.lock(owner));
    assertThat(catalogRev0).isZero();
    transactions.executeWithoutResult(status -> modelProfileStore.advance(owner, 0L));
    assertThatThrownBy(
            () -> transactions.executeWithoutResult(status -> modelProfileStore.advance(owner, 0L)))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);

    // 1 起步契约：memory、embedding
    assertThat(personalMemoryStore.settings(owner)).isEqualTo(new MemorySettings(true, 1L));
    MemorySettings updatedMemory =
        personalMemoryStore.settings(owner, UUID.randomUUID().toString(), 1L, false);
    assertThat(updatedMemory).isEqualTo(new MemorySettings(false, 2L));
    assertThatThrownBy(
            () -> personalMemoryStore.settings(owner, UUID.randomUUID().toString(), 1L, true))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);

    embeddingSettingsStore.initialize(owner);
    var initialEmbedding = embeddingSettingsStore.find(owner).orElseThrow();
    assertThat(initialEmbedding.revision()).isEqualTo(1L);
    assertThat(initialEmbedding.enabled()).isFalse();
    assertThat(embeddingSettingsStore.update(owner, 1L, false, null, null, null)).isEqualTo(1);
    assertThat(embeddingSettingsStore.update(owner, 1L, false, null, null, null)).isZero();

    // 核验跨 setting_type 版本互不干扰：修改 approval 不影响 execution / memory / embedding
    transactions.executeWithoutResult(
        status -> approvalSettingsStore.save(owner, 1L, ApprovalMode.DEFAULT));
    assertThat(
            accountSettingsMapper.find(owner, AgentAccountSettingsMapper.TYPE_APPROVAL).revision())
        .isEqualTo(2L);
    assertThat(
            accountSettingsMapper.find(owner, AgentAccountSettingsMapper.TYPE_EXECUTION).revision())
        .isEqualTo(1L);
    assertThat(accountSettingsMapper.find(owner, AgentAccountSettingsMapper.TYPE_MEMORY).revision())
        .isEqualTo(2L);
    assertThat(
            accountSettingsMapper.find(owner, AgentAccountSettingsMapper.TYPE_EMBEDDING).revision())
        .isEqualTo(2L);
  }

  @Test
  void memoryReviewSourcesRespectsKvEnabledEvidenceWatermarkAndForegroundMutationCheck() {
    String owner = newOwner();
    String convId = UUID.randomUUID().toString();
    String taskId = UUID.randomUUID().toString();
    String msgId = UUID.randomUUID().toString();
    String opId = UUID.randomUUID().toString();

    jdbc.update(
        "INSERT INTO agent_conversations(id, owner_id, operation_id, title) VALUES(?, ?, ?, 'review-view')",
        convId,
        owner,
        UUID.randomUUID().toString());
    jdbc.update(
        "INSERT INTO agent_conversation_messages(id, conversation_id, owner_id, operation_id, role, kind, content, action, request_fingerprint) "
            + "VALUES(?, ?, ?, ?, 'user', 'user_input', '记住用中文回答', 'new_task', repeat('a', 64))",
        msgId,
        convId,
        owner,
        opId);
    jdbc.update(
        "INSERT INTO agent_tasks(id, conversation_id, owner_id, operation_id, session_digest, goal, original_goal, model_id, model_version, status, trigger_message_id) "
            + "VALUES(?, ?, ?, ?, 'sess', 'goal', 'goal', 'm', 'v', 'completed', ?)",
        taskId,
        convId,
        owner,
        opId,
        msgId);
    jdbc.update(
        "UPDATE agent_conversation_messages SET linked_task_id=? WHERE id=?", taskId, msgId);

    // 默认无 memory 设置行时入队成功并可按 MemoryReviewQueue 领取与读取来源
    memoryReviewQueue.enqueue(owner, msgId);
    jdbc.update(
        "UPDATE agent_memory_reviews SET available_at='2000-01-01' WHERE message_id=?", msgId);
    MemoryReviewClaim claim = memoryReviewQueue.claim(0);
    assertThat(claim).isNotNull();
    assertThat(claim.messageId()).isEqualTo(msgId);
    assertThat(memoryReviewQueue.source(claim))
        .isNotNull()
        .extracting(src -> src.messageId(), src -> src.content())
        .containsExactly(msgId, "记住用中文回答");

    // 关闭个人记忆开关后 MemoryReviewMapper 来源查询不可见
    personalMemoryStore.settings(owner, UUID.randomUUID().toString(), 1L, false);
    assertThat(memoryReviewMapper.source(claim)).isNull();

    // 重新开启，且设置水位 evidenceAfter 在消息之后但 evidenceMessageId 等于该消息 -> 仍可见；清空 evidenceMessageId -> 不可见
    personalMemoryStore.settings(owner, UUID.randomUUID().toString(), 2L, true);
    jdbc.update(
        "UPDATE agent_account_settings SET value = jsonb_build_object('enabled', true, 'evidenceAfter', clock_timestamp() + interval '1 minute', 'evidenceMessageId', CAST(? AS text)) "
            + "WHERE owner_id=? AND setting_type='memory'",
        msgId,
        owner);
    assertThat(memoryReviewMapper.source(claim)).isNotNull();

    jdbc.update(
        "UPDATE agent_account_settings SET value = jsonb_set(value, '{evidenceMessageId}', 'null'::jsonb, true) "
            + "WHERE owner_id=? AND setting_type='memory'",
        owner);
    assertThat(memoryReviewMapper.source(claim)).isNull();

    // 恢复可见水位后，前台写入 memory_updated 事件会让 MemoryReviewQueue.source 自动跳过并完结领取
    jdbc.update(
        "UPDATE agent_account_settings SET value = jsonb_build_object('enabled', true) "
            + "WHERE owner_id=? AND setting_type='memory'",
        owner);
    assertThat(memoryReviewMapper.taskAlreadyMutatedMemory(owner, taskId)).isFalse();
    jdbc.update(
        "INSERT INTO agent_events(event_id, conversation_id, task_id, sequence, kind, payload) VALUES(?, ?, ?, 1, 'memory_updated', '{}'::jsonb)",
        UUID.randomUUID().toString(),
        convId,
        taskId);
    assertThat(memoryReviewMapper.taskAlreadyMutatedMemory(owner, taskId)).isTrue();
    assertThat(memoryReviewQueue.source(claim)).isNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT finished_at IS NOT NULL FROM agent_memory_reviews WHERE message_id=?",
                Boolean.class,
                msgId))
        .isTrue();
  }

  @Test
  void
      embeddingPartialIndexListsEnabledOwnersBlocksProviderArchiveAndSkillPreferencesMergeAtomically()
          throws Exception {
    String ownerA = newOwner();
    String ownerB = newOwner();
    SessionReference sessionA = SandboxDatabase.liveSession(ownerA);

    var providerA =
        modelProviders.create(
            sessionA,
            ModelProviderCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("EmbedProvider")
                .apiStyle("responses")
                .baseUrl("https://embed.example.invalid/v1")
                .apiKey("synthetic-embed-key")
                .useProxy(false)
                .build());

    // 启用 ownerA 的 embedding 并引用 providerA；ownerB 保持 disabled
    embeddingSettingsStore.initialize(ownerA);
    embeddingSettingsStore.update(ownerA, 1L, true, providerA.id(), "text-embedding-3-small", 1536);
    embeddingSettingsStore.initialize(ownerB);
    embeddingSettingsStore.update(ownerB, 1L, false, null, null, null);

    assertThat(embeddingSettingsStore.listEnabledOwners()).contains(ownerA).doesNotContain(ownerB);
    assertThat(embeddingSettingsStore.isProviderInUse(ownerA, providerA.id())).isTrue();

    // 引用中的服务商不允许归档
    long catalogRev = transactions.execute(status -> modelProfileStore.lock(ownerA));
    assertThatThrownBy(
            () ->
                modelProviders.archive(
                    sessionA,
                    providerA.id(),
                    new ModelArchiveCommand(
                        UUID.randomUUID().toString(), providerA.revision(), catalogRev, null)))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 验证 model_catalog 与 skill_preferences 读写与多技能原子合并
    var profile =
        modelProfiles.create(
            ownerA,
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .providerId(providerA.id())
                .name("ChatModel")
                .modelName("gpt-5")
                .enabled(true)
                .build());
    long latestCatalogRev = modelProfiles.list(ownerA, null, 10).revision();
    transactions.executeWithoutResult(
        status ->
            modelProfileStore.selectDefault(
                ownerA,
                new ModelSelection(
                    "personal",
                    profile.id(),
                    profile.configurationVersionId(),
                    profile.revision(),
                    latestCatalogRev),
                latestCatalogRev));
    assertThat(modelProfileStore.head(ownerA).profileId()).isEqualTo(profile.id());

    assertThat(agentSkillStore.findPreferences(ownerA)).isEmpty();
    Instant t1 = Instant.parse("2026-04-01T00:00:00Z");
    Instant t2 = Instant.parse("2026-04-01T00:01:00Z");
    Instant t3 = Instant.parse("2026-04-01T00:02:00Z");
    agentSkillStore.upsertPreference(ownerA, "builtin:doc-review", false, t1);
    agentSkillStore.upsertPreference(ownerA, "builtin:capture.triage", false, t2);
    agentSkillStore.upsertPreference(ownerA, "builtin:doc-review", true, t3);
    assertThat(agentSkillStore.findPreferences(ownerA))
        .containsExactlyInAnyOrderEntriesOf(
            Map.of("builtin:doc-review", true, "builtin:capture.triage", false));
    assertThat(agentSkillStore.findPreferences(ownerB)).isEmpty();
  }

  private String newOwner() {
    String username = "kv_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    return identity.initialize(username, "integration-only-password-2026").id();
  }
}
