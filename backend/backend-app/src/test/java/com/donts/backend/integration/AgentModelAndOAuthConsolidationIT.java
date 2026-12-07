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
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewClaim;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewQueue;
import com.donts.backend.application.activity.WorkspaceActivityService;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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
  @Autowired WorkspaceActivityService workspaceActivityService;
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
  void consolidatedV1SchemaDropsLegacyModelConversationOAuthTablesAndInstallsUnifiedObjects() {
    for (String legacy : DROPPED_LEGACY_TABLES) {
      assertThat(jdbc.queryForObject("SELECT to_regclass('public." + legacy + "')", String.class))
          .as("旧表 %s 应在整合基线中移除", legacy)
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
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_workspace_model_requests')", String.class))
        .as("V3 应移除 agent_workspace_model_requests 视图")
        .isNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_memory_reviews_waiting_for_model')",
                String.class))
        .as("V3 应移除 agent_memory_reviews_waiting_for_model 视图")
        .isNull();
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

    // V3 严格阶段隔离：任务处于运行态时，无论是否已发起模型请求，后台记忆回顾均不得抢跑领取
    memoryReviewQueue.enqueue(owner, msgA.id());
    jdbc.update(
        "UPDATE agent_memory_reviews SET available_at='2000-01-01' WHERE message_id=?", msgA.id());
    assertThat(memoryReviewQueue.claim(0)).isNull();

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

    // 核验 WorkspaceActivityService 基表统计、usedSelection，以及运行中任务仍阻止后台记忆领取
    var activityAfterBound = workspaceActivityService.summary(owner, "7d", "UTC");
    assertThat(activityAfterBound.modelRequests()).isEqualTo(1L);
    assertThat(activityAfterBound.knownTokens()).isEqualTo(950L);
    assertThat(memoryReviewQueue.claim(0)).isNull();
    assertThat(taskModelSelectionStore.usedSelection(owner, conv.id(), taskA.id(), msgA.id()))
        .isPresent();

    // 路径 B：在同一运行上直接 reserveModel（无 insertBinding）-> 结算成功但不得污染 binding 与工作区模型统计
    String reqDirect = op();
    taskBudgetStore.reserveModel(leaseA, reqDirect, 200);
    taskBudgetStore.reserveModel(leaseA, reqDirect, 200);
    assertThatThrownBy(() -> taskBudgetStore.reserveModel(leaseA, reqDirect, 201))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);
    assertThat(taskModelSelectionStore.binding(reqDirect)).isEmpty();
    taskBudgetStore.settleModel(leaseA, reqDirect, 400, 60, 100);
    var activityAfterDirect = workspaceActivityService.summary(owner, "7d", "UTC");
    assertThat(activityAfterDirect.modelRequests()).isEqualTo(1L);
    assertThat(activityAfterDirect.knownTokens()).isEqualTo(950L);
    var cacheUsage = taskBudgetStore.promptCacheUsage(owner, conv.id());
    assertThat(cacheUsage).isNotNull();
    assertThat(cacheUsage.settledRequests()).isEqualTo(2);
    assertThat(cacheUsage.inputTokens()).isEqualTo(1200L);
    assertThat(cacheUsage.cachedTokens()).isEqualTo(400L);

    taskStore.finish(leaseA, null, null);
    // 任务退出活跃态后，后台记忆回顾立即按序领取
    MemoryReviewClaim claimA = memoryReviewQueue.claim(0);
    assertThat(claimA).isNotNull();
    assertThat(claimA.messageId()).isEqualTo(msgA.id());
    memoryReviewQueue.complete(claimA, memoryReviewQueue.source(claimA), () -> {});

    // 另一任务仅执行 direct reserveModel：任务运行期间同样阻断后台记忆回顾，终态后释放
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
    memoryReviewQueue.enqueue(owner, msgB.id());
    jdbc.update(
        "UPDATE agent_memory_reviews SET available_at='2000-01-01' WHERE message_id=?", msgB.id());
    assertThat(memoryReviewQueue.claim(0)).isNull();
    taskStore.finish(leaseB, null, null);
    MemoryReviewClaim claimB = memoryReviewQueue.claim(0);
    assertThat(claimB).isNotNull();
    assertThat(claimB.messageId()).isEqualTo(msgB.id());
    memoryReviewQueue.complete(claimB, memoryReviewQueue.source(claimB), () -> {});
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
