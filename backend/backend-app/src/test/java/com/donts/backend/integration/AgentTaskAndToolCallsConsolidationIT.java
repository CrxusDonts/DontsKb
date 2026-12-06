package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommand;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceSettingsStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpMapper;
import com.donts.backend.agent.infrastructure.persistence.task.DelegatedTaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DuplicateKeyException;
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
 * 批次 4（V8）专项验收测试（Review Focus #2 &amp; #4）：
 * 验证 12 张旧表无损迁移与移除（保留 {@code agent_task_mcp_business_access}）、
 * {@code agent_budget_limit(task, metric)} 多周期/沙箱回退/非法参数（22023）、
 * {@code agent_tasks.attributes} 逐 key 原子更新不覆盖兄弟 key、
 * {@code agent_task_revisions} 同修订合并上下文快照与最终答复，
 * 以及 {@code agent_tool_calls} 200 字符键长 + {@code tool_attempt} 多行审计 + 其余 4 类严格幂等唯一。
 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentTaskAndToolCallsConsolidationIT {
  private static final List<String> DROPPED_LEGACY_TABLES =
      List.of(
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
          "agent_sandbox_commands");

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
  @Autowired TaskBudgetStore taskBudgetStore;
  @Autowired CapabilityStore capabilityStore;
  @Autowired ExecutionPolicyStore executionPolicyStore;
  @Autowired SandboxStore sandboxStore;
  @Autowired SandboxCommandStore sandboxCommandStore;
  @Autowired ToolServiceSettingsStore toolServiceSettingsStore;
  @Autowired ConversationWorkingSetStore workingSetStore;
  @Autowired ScheduleStore scheduleStore;
  @Autowired TaskMapper taskMapper;
  @Autowired McpMapper mcpMapper;
  @Autowired DelegatedTaskMapper delegatedTaskMapper;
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
  void consolidatedV1SchemaDropsTwelveLegacyTaskToolTablesAndKeepsMcpAccess() {
    for (String legacy : DROPPED_LEGACY_TABLES) {
      assertThat(jdbc.queryForObject("SELECT to_regclass('public." + legacy + "')", String.class))
          .as("旧表 %s 应在整合基线中移除", legacy)
          .isNull();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_task_mcp_business_access')", String.class))
        .as("agent_task_mcp_business_access 必须明确保留")
        .isNotNull();
    assertThat(
            jdbc.queryForObject("SELECT to_regclass('public.agent_task_revisions')", String.class))
        .isNotNull();
    assertThat(jdbc.queryForObject("SELECT to_regclass('public.agent_tool_calls')", String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_tasks_schedule_scheduled_for_uidx')",
                String.class))
        .isNotNull();
    assertThat(
            jdbc.queryForObject(
                "SELECT to_regclass('public.agent_tool_calls_idempotent_call_idx')", String.class))
        .isNotNull();
  }

  @Test
  void agentBudgetLimitHandlesPolicyEpochsSandboxFallbackAndRejectsInvalidMetric()
      throws Exception {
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
                .goal("budget function test")
                .build());

    // 1. 写入 epoch=2 自定义策略并切换 budget_epoch -> 精确读取 epoch=2 限额
    var epoch1 = executionPolicyStore.find(owner, task.id(), 1).orElseThrow();
    var epoch2 =
        ExecutionPolicySnapshot.builder()
            .ownerId(epoch1.ownerId())
            .taskId(epoch1.taskId())
            .budgetEpoch(2)
            .limits(new ExecutionLimits(200_000L, 77, 111, 64_000, 16, 64))
            .modelId(epoch1.modelId())
            .modelVersion(epoch1.modelVersion())
            .initialOptions(epoch1.initialOptions())
            .limitedFields(epoch1.limitedFields())
            .build();
    executionPolicyStore.insert(epoch2);
    jdbc.update("UPDATE agent_tasks SET budget_epoch=2 WHERE id=?", task.id());
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'model')", Integer.class, task.id()))
        .isEqualTo(77);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'tools')", Integer.class, task.id()))
        .isEqualTo(111);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'millis')", Integer.class, task.id()))
        .isEqualTo(200_000);

    // 2. 无策略且沙箱未激活 -> 回退默认常量 12 / 32 / 300000
    jdbc.update("UPDATE agent_tasks SET budget_epoch=3 WHERE id=?", task.id());
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'model')", Integer.class, task.id()))
        .isEqualTo(12);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'tools')", Integer.class, task.id()))
        .isEqualTo(32);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'millis')", Integer.class, task.id()))
        .isEqualTo(300_000);

    // 3. 激活沙箱后无策略 -> 回退沙箱默认常量 30 / 80 / 600000
    sandboxStore.activate(owner, task.id(), "tpl-fallback");
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'model')", Integer.class, task.id()))
        .isEqualTo(30);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'tools')", Integer.class, task.id()))
        .isEqualTo(80);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?,'millis')", Integer.class, task.id()))
        .isEqualTo(600_000);

    // 4. 未知任务返回基础默认值
    assertThat(
            jdbc.queryForObject(
                "SELECT agent_budget_limit('non-existent-task','model')", Integer.class))
        .isEqualTo(12);

    // 5. 非法或空 metric 抛 SQLState 22023
    assertThatThrownBy(
            () ->
                jdbc.queryForObject(
                    "SELECT agent_budget_limit(?,'unknown')", Integer.class, task.id()))
        .isInstanceOf(DataAccessException.class)
        .hasCauseInstanceOf(SQLException.class)
        .satisfies(
            ex -> assertThat(((SQLException) ex.getCause()).getSQLState()).isEqualTo("22023"));
    assertThatThrownBy(
            () ->
                jdbc.queryForObject("SELECT agent_budget_limit(?, NULL)", Integer.class, task.id()))
        .isInstanceOf(DataAccessException.class)
        .hasCauseInstanceOf(SQLException.class)
        .satisfies(
            ex -> assertThat(((SQLException) ex.getCause()).getSQLState()).isEqualTo("22023"));
  }

  @Test
  void taskAttributesUpdatesAreAtomicPerKeyAndPreserveSiblingKeys() throws Exception {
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
                .goal("atomic attributes test")
                .build());

    CapabilitySnapshot capBefore = capabilityStore.find(owner, task.id()).orElseThrow();
    ExecutionPolicySnapshot epoch1 = executionPolicyStore.find(owner, task.id(), 1).orElseThrow();

    // 1. 写入 epoch=2 策略不覆盖 epoch=1、capabilities、sandbox；同 epoch 重复写入拒绝
    ExecutionPolicySnapshot epoch2 =
        ExecutionPolicySnapshot.builder()
            .ownerId(epoch1.ownerId())
            .taskId(epoch1.taskId())
            .budgetEpoch(2)
            .limits(epoch1.limits())
            .modelId(epoch1.modelId())
            .modelVersion(epoch1.modelVersion())
            .initialOptions(epoch1.initialOptions())
            .limitedFields(epoch1.limitedFields())
            .build();
    executionPolicyStore.insert(epoch2);
    assertThat(executionPolicyStore.find(owner, task.id(), 1)).contains(epoch1);
    assertThat(executionPolicyStore.find(owner, task.id(), 2)).contains(epoch2);
    assertThatThrownBy(() -> executionPolicyStore.insert(epoch2))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    // 2. 激活沙箱不覆盖其他兄弟 key，且首次 templateId 不会被二次激活覆盖
    sandboxStore.activate(owner, task.id(), "tpl-1");
    sandboxStore.activate(owner, task.id(), "tpl-2");
    assertThat(sandboxStore.template(owner, task.id())).isEqualTo("tpl-1");
    assertThat(sandboxStore.options(owner, task.id())).isEqualTo(ExecutionInputs.empty());
    assertThat(capabilityStore.find(owner, task.id())).contains(capBefore);
    assertThat(executionPolicyStore.find(owner, task.id(), 1)).contains(epoch1);
    assertThat(executionPolicyStore.find(owner, task.id(), 2)).contains(epoch2);

    // 3. toolServices 逐 provider 绑定互不覆盖且同 provider 幂等保留首次值
    String e2bVer1 = op();
    String e2bVer2 = op();
    String tavilyVer = op();
    toolServiceSettingsStore.bind(owner, task.id(), ToolServiceProvider.E2B, e2bVer1);
    toolServiceSettingsStore.bind(owner, task.id(), ToolServiceProvider.E2B, e2bVer2);
    toolServiceSettingsStore.bind(owner, task.id(), ToolServiceProvider.TAVILY, tavilyVer);
    assertThat(toolServiceSettingsStore.taskVersion(owner, task.id(), ToolServiceProvider.E2B))
        .contains(e2bVer1);
    assertThat(toolServiceSettingsStore.taskVersion(owner, task.id(), ToolServiceProvider.TAVILY))
        .contains(tavilyVer);

    // 4. capabilities 幂等重放通过、篡改拒绝
    capabilityStore.insert(owner, capBefore);
    CapabilitySnapshot mutated =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(task.id())
            .admissionGoalRevision(1)
            .toolNames(Set.of("execute"))
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .build();
    assertThatThrownBy(() -> capabilityStore.insert(owner, mutated))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);
  }

  @Test
  void agentTaskRevisionsCoalescesContextSnapshotAndFinalResultOnSameRevision() throws Exception {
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
                .goal("revision coalesce")
                .build());

    FrozenConversationContext snap1 =
        new FrozenConversationContext(
            new HistoryWindow(List.of(), 0),
            ConversationContextSnapshot.builder().refs(List.of()).omitted(0).build());
    // 路径 A：先 freeze 快照，再写同一修订的最终答复 -> 原子合并到同一行
    workingSetStore.freeze(owner, task.id(), 1L, snap1);
    assertThat(workingSetStore.frozen(owner, task.id(), 1L)).contains(snap1);
    taskMapper.insertTaskResult(task.id(), 1L, "修订1最终答复", "{\"policy\":\"v2\"}");
    taskMapper.insertTaskResult(task.id(), 1L, "不得覆盖", "{\"policy\":\"v2\"}");
    assertThat(workingSetStore.frozen(owner, task.id(), 1L)).contains(snap1);
    assertThat(
            jdbc.queryForObject(
                "SELECT result_body FROM agent_task_revisions WHERE task_id=? AND goal_revision=1",
                String.class,
                task.id()))
        .isEqualTo("修订1最终答复");

    // 路径 B：先写结果，再 freeze 同一修订的快照 -> 未 freeze 前 frozen 返回空，freeze 后双字段共存
    taskMapper.insertTaskResult(task.id(), 2L, "修订2先写结果", "{\"policy\":\"v2\"}");
    assertThat(workingSetStore.frozen(owner, task.id(), 2L)).isEmpty();
    workingSetStore.freeze(owner, task.id(), 2L, snap1);
    assertThat(workingSetStore.frozen(owner, task.id(), 2L)).contains(snap1);
    assertThat(
            jdbc.queryForObject(
                "SELECT result_body FROM agent_task_revisions WHERE task_id=? AND goal_revision=2",
                String.class,
                task.id()))
        .isEqualTo("修订2先写结果");
  }

  @Test
  void agentToolCallsSupportsMultiAttemptAuditAndStrictIdempotencyForFourCallKinds()
      throws Exception {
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
                .goal("unified tool calls")
                .build());
    RunLease lease = claimTask(task.id());

    String callId200 = "x".repeat(200);
    String toolName200 = "y".repeat(200);
    String hashA = "a".repeat(64);
    String hashB = "b".repeat(64);

    // 1. tool_attempt：同 (task_id, goal_revision, call_id) 允许追加多行重试审计（200 字符 call_id）
    String toolName64 = "t".repeat(64);
    taskBudgetStore.reserveTool(lease, toolName64, callId200, hashA, false, false);
    taskBudgetStore.reserveTool(lease, toolName64, callId200, hashB, false, false);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_tool_calls WHERE task_id=? AND call_kind='tool_attempt' AND call_id=?",
                Integer.class,
                lease.taskId(),
                callId200))
        .isEqualTo(2);

    // 2. mcp：同 call_id 严格 ON CONFLICT DO NOTHING 仅留首次记录，并支持 audit 更新
    String connId = op();
    mcpMapper.begin(op(), lease, callId200, connId, toolName200, hashA);
    mcpMapper.begin(op(), lease, callId200, connId, toolName200, hashB);
    assertThat(mcpMapper.callHash(lease, callId200)).isEqualTo(hashA);
    assertThat(mcpMapper.audit(lease, callId200, connId, toolName200, "succeeded", hashB))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_tool_calls WHERE task_id=? AND call_kind='mcp' AND call_id=?",
                Integer.class,
                lease.taskId(),
                callId200))
        .isEqualTo(1);

    // 3. schedule：严格按 (task_id, goal_revision, 'schedule', call_id) 唯一，重复写入触发 DuplicateKeyException
    scheduleStore.saveReceipt(
        lease.taskId(), lease.goalRevision(), callId200, hashA, "{\"status\":\"created\"}");
    var scheduleReceipt = scheduleStore.receipt(lease.taskId(), lease.goalRevision(), callId200);
    assertThat(scheduleReceipt).isNotNull();
    assertThat(scheduleReceipt.fingerprint()).isEqualTo(hashA);
    assertThatThrownBy(
            () ->
                scheduleStore.saveReceipt(
                    lease.taskId(), lease.goalRevision(), callId200, hashB, "{\"status\":\"dup\"}"))
        .isInstanceOf(DuplicateKeyException.class);

    // 4. delegation：严格唯一，重复写入触发 DuplicateKeyException
    delegatedTaskMapper.record(lease, callId200, hashA, "[\"child-a\"]");
    var delegationCall = delegatedTaskMapper.call(lease, callId200);
    assertThat(delegationCall).isNotNull();
    assertThat(delegationCall.fingerprint()).isEqualTo(hashA);
    assertThatThrownBy(() -> delegatedTaskMapper.record(lease, callId200, hashB, "[\"child-b\"]"))
        .isInstanceOf(DuplicateKeyException.class);

    // 5. sandbox_command：同 200 字符 call_id 跨 call_kind 互不冲突，同 call_kind 严格唯一并支持状态迁移
    String sandboxRunId = op();
    SandboxCommand dispatched =
        SandboxCommand.builder()
            .callId(callId200)
            .inputHash(hashA)
            .state("dispatched")
            .command("echo hi")
            .startedAt(Instant.now())
            .build();
    sandboxCommandStore.insert(lease, sandboxRunId, dispatched);
    assertThat(sandboxCommandStore.find(owner, lease.taskId(), lease.goalRevision(), callId200))
        .isPresent();
    assertThatThrownBy(() -> sandboxCommandStore.insert(lease, sandboxRunId, dispatched))
        .isInstanceOf(DuplicateKeyException.class);
    SandboxCommand finished =
        dispatched.toBuilder().state("succeeded").exitCode(0).stdout("hi\n").build();
    sandboxCommandStore.save(lease, sandboxRunId, finished);
    assertThat(sandboxCommandStore.run(owner, sandboxRunId))
        .singleElement()
        .extracting(SandboxCommand::state)
        .isEqualTo("succeeded");
    assertThat(sandboxCommandStore.goal(owner, lease.taskId(), lease.goalRevision(), 0)).hasSize(1);

    // 合计 5 种 call_kind 共 6 行（tool_attempt 2 行 + 其余 4 类各 1 行）
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_tool_calls WHERE task_id=?",
                Integer.class,
                lease.taskId()))
        .isEqualTo(6);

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
    String username = "v8_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    return identity.initialize(username, "integration-only-password-2026").id();
  }

  private static String op() {
    return UUID.randomUUID().toString();
  }
}
