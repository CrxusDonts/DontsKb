package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.identity.api.IdentityApi;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentExecutionPolicyAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired TaskBudgetStore budgets;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired ExecutionPolicyStore policies;
  @Autowired com.donts.backend.agent.application.task.CorrectionProgress progress;
  @Autowired com.donts.backend.agent.application.task.ExecutionPolicies settings;
  @Autowired IdentityApi identity;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+"))
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> java.util.Base64.getEncoder().encodeToString(new byte[32]));
  }

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
    return value;
  }

  @Test
  void admissionFreezesPolicyAndSqlReadsItWithoutExpandingLegacyEpochs() {
    String owner =
        identity
            .initialize(
                "policy-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-policy-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("预算")
                .executionInputs(ExecutionInputs.empty())
                .build());
    assertThat(policies.find(owner, task.id(), 1)).isPresent();
    assertThat(policies.find(UUID.randomUUID().toString(), task.id(), 1)).isEmpty();
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?, 'model')", Integer.class, task.id()))
        .isEqualTo(128);
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?, 'millis')", Integer.class, task.id()))
        .isEqualTo(3_600_000);
    jdbc.update("DELETE FROM agent_execution_policies WHERE task_id=?", task.id());
    assertThat(
            jdbc.queryForObject("SELECT agent_budget_limit(?, 'model')", Integer.class, task.id()))
        .isEqualTo(12);
    tasks.cancel(owner, task.id());
  }

  @Test
  void outputReservationIsIdempotentAndSettlesOnlyTrustedUsage() {
    String owner =
        identity
            .initialize(
                "meter-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-meter-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("计量")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    String operation = UUID.randomUUID().toString();
    budgets.reserveModel(lease, operation, 16_384);
    budgets.reserveModel(lease, operation, 16_384);
    var reserved = conversations.snapshot(owner, conversation).tasks().getFirst();
    int remainingOutput = reserved.executionPolicy().limits().outputTokens() - 16_384;
    assertThat(budgets.canReserveOutputTokens(lease, remainingOutput)).isTrue();
    assertThat(budgets.canReserveOutputTokens(lease, remainingOutput + 1)).isFalse();
    assertThat(reserved.executionPolicy().budgetEpoch()).isEqualTo(1);
    assertThat(reserved.executionUsage().outputTokensReserved()).isEqualTo(16_384);
    assertThat(reserved.executionUsage().outputUsageUnknownAttempts()).isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT model_requests FROM agent_runs WHERE id=?", Integer.class, lease.runId()))
        .isEqualTo(1);
    budgets.settleModel(lease, operation, 300, 250, 50);
    assertThat(
            conversations
                .snapshot(owner, conversation)
                .tasks()
                .getFirst()
                .executionUsage()
                .outputTokensUsed())
        .isEqualTo(250);
    assertThat(
            jdbc.queryForObject(
                "SELECT charged_output FROM agent_model_reservations WHERE operation_id=?",
                Integer.class,
                operation))
        .isEqualTo(250);
    budgets.settleModel(lease, operation, 300, 250, 50);
    assertThat(
            jdbc.queryForObject(
                "SELECT charged_output FROM agent_model_reservations WHERE operation_id=?",
                Integer.class,
                operation))
        .isEqualTo(250);
    tasks.cancel(owner, task.id());
    tasks.finish(lease, null, "test");
  }

  @Test
  void onlyTheSameResolvedProductAskCanReuseItsLogicalCharge() {
    String owner =
        identity
            .initialize(
                "ask-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-ask-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("审批")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    budgets.reserveTool(lease, "apply_document_candidate", "call-1", "a".repeat(64), true, false);
    assertThatThrownBy(
            () ->
                budgets.reserveTool(lease, "create_capture", "call-1", "a".repeat(64), true, false))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                budgets.reserveTool(
                    lease, "apply_document_candidate", "call-1", "b".repeat(64), true, false))
        .isInstanceOf(RuntimeException.class);
    jdbc.update(
        "INSERT INTO agent_proposals(id,task_id,owner_id,run_id,goal_revision,call_id,kind,target_id,base_revision,summary,digest,status,body,receipt) VALUES(?,?,?,?,?,'call-1','document_edit',?,1,'test',?,'applied','{}',CAST(? AS jsonb))",
        UUID.randomUUID().toString(),
        task.id(),
        owner,
        lease.runId(),
        lease.goalRevision(),
        UUID.randomUUID().toString(),
        "a".repeat(64),
        "{\"revision\":1,\"changedBlockIds\":[]}");
    jdbc.update("UPDATE agent_runs SET status='blocked' WHERE id=?", lease.runId());
    jdbc.update("UPDATE agent_tasks SET status='queued' WHERE id=?", task.id());
    var resumed = tasks.claim().orElseThrow();
    budgets.reserveTool(resumed, "apply_document_candidate", "call-1", "a".repeat(64), true, true);
    budgets.reserveTool(resumed, "apply_document_candidate", "call-1", "a".repeat(64), true, true);
    assertThat(
            jdbc.queryForObject(
                "SELECT sum(tool_calls) FROM agent_runs WHERE task_id=?", Integer.class, task.id()))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_tool_attempts WHERE task_id=?",
                Integer.class,
                task.id()))
        .isEqualTo(3);
    budgets.reserveTool(resumed, "apply_document_candidate", "call-1", "a".repeat(64), true, false);
    budgets.reserveTool(resumed, "search_knowledge", "read-1", "c".repeat(64), false, false);
    budgets.reserveTool(resumed, "search_knowledge", "read-1", "c".repeat(64), false, false);
    assertThat(
            jdbc.queryForObject(
                "SELECT sum(tool_calls) FROM agent_runs WHERE task_id=?", Integer.class, task.id()))
        .isEqualTo(4);
    tasks.cancel(owner, task.id());
    assertThatThrownBy(
            () ->
                budgets.reserveTool(
                    resumed, "search_knowledge", "read-2", "c".repeat(64), false, false))
        .isInstanceOf(RuntimeException.class);
    tasks.finish(resumed, null, "test");
  }

  @Test
  void concurrentDispatchesCannotOverspendAndUnknownUsageRetainsReservation() {
    String owner =
        identity
            .initialize(
                "concurrent-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-concurrent-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("并发")
                .executionInputs(ExecutionInputs.empty())
                .build());
    jdbc.update(
        "UPDATE agent_execution_policies SET snapshot=jsonb_set(snapshot,'{limits,outputTokens}','32768') WHERE task_id=?",
        task.id());
    var lease = tasks.claim().orElseThrow();
    var workers = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();
    try {
      var attempts =
          java.util.stream.IntStream.range(0, 3)
              .mapToObj(
                  i ->
                      workers.submit(
                          () -> {
                            try {
                              budgets.reserveModel(lease, UUID.randomUUID().toString(), 16_384);
                              return true;
                            } catch (com.donts.backend.common.error.BusinessException exhausted) {
                              return false;
                            }
                          }))
              .toList();
      long successful =
          attempts.stream()
              .filter(
                  future -> {
                    try {
                      return future.get();
                    } catch (Exception error) {
                      throw new RuntimeException(error);
                    }
                  })
              .count();
      assertThat(successful).isEqualTo(2);
      assertThat(
              jdbc.queryForObject(
                  "SELECT sum(charged_output) FROM agent_model_reservations WHERE task_id=?",
                  Integer.class,
                  task.id()))
          .isEqualTo(32_768);
      assertThat(
              jdbc.queryForObject(
                  "SELECT count(*) FROM agent_model_reservations WHERE task_id=? AND NOT settled",
                  Integer.class,
                  task.id()))
          .isEqualTo(2);
      tasks.cancel(owner, task.id());
      assertThatThrownBy(() -> budgets.reserveModel(lease, UUID.randomUUID().toString(), 16_384))
          .isInstanceOf(RuntimeException.class);
      tasks.finish(lease, null, "test");
    } finally {
      workers.close();
    }
  }

  @Test
  void correctionProgressSurvivesRunChangesAndResetsOnSourceOrDiagnosticChange() {
    String owner =
        identity
            .initialize(
                "progress-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-progress-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("修正")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var first = tasks.claim().orElseThrow();
    assertThat(
            progress.observe(first, "document", "target", "a".repeat(64), "b".repeat(64), "call-1"))
        .isFalse();
    jdbc.update("UPDATE agent_runs SET status='blocked' WHERE id=?", first.runId());
    jdbc.update("UPDATE agent_tasks SET status='queued' WHERE id=?", task.id());
    var resumed = tasks.claim().orElseThrow();
    assertThatThrownBy(
            () ->
                progress.observe(
                    first, "document", "target", "a".repeat(64), "b".repeat(64), "call-1"))
        .isInstanceOf(RuntimeException.class);
    assertThat(
            progress.observe(
                resumed, "document", "target", "a".repeat(64), "b".repeat(64), "call-2"))
        .isFalse();
    assertThat(
            progress.observe(
                resumed, "document", "target", "a".repeat(64), "b".repeat(64), "call-2"))
        .isFalse();
    assertThatThrownBy(
            () ->
                progress.observe(
                    resumed, "document", "target", "f".repeat(64), "b".repeat(64), "call-2"))
        .isInstanceOf(RuntimeException.class);
    assertThat(
            progress.observe(
                resumed, "document", "target", "a".repeat(64), "b".repeat(64), "call-3"))
        .isTrue();
    assertThat(
            progress.observe(
                resumed, "document", "target", "a".repeat(64), "c".repeat(64), "call-4"))
        .isFalse();
    assertThat(
            progress.observe(
                resumed, "document", "target", "d".repeat(64), "c".repeat(64), "call-5"))
        .isFalse();
    tasks.cancel(owner, task.id());
    tasks.finish(resumed, null, "test");
  }

  @Test
  void explicitResumeFreezesNewSettingsWithoutErasingOldUsage() {
    String owner =
        identity
            .initialize(
                "epoch-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-epoch-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("继续")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    assertThat(budgets.remaining(lease).modelRequests()).isEqualTo(128);
    budgets.reserveModel(lease, UUID.randomUUID().toString(), 16_384);
    tasks.finish(lease, null, "test_blocked");
    var values =
        new com.donts.backend.agent.application.task.dto.ExecutionSettingsValues(
            120_000, 2, 3, 32_768);
    var command =
        new com.donts.backend.agent.application.task.dto.ExecutionSettingsCommand(
            UUID.randomUUID().toString(), 0L, values);
    assertThat(settings.save(owner, command).revision()).isEqualTo(1);
    assertThat(settings.save(owner, command).revision()).isEqualTo(1);
    assertThat(settings.get(owner).requested()).isEqualTo(values);
    assertThat(settings.get(UUID.randomUUID().toString()).revision()).isZero();
    tasks.resume(session, task.id(), UUID.randomUUID().toString(), 1);
    assertThat(policies.find(owner, task.id(), 1).orElseThrow().limits().modelRequests())
        .isEqualTo(128);
    assertThat(policies.find(owner, task.id(), 2).orElseThrow().limits().modelRequests())
        .isEqualTo(2);
    assertThat(
            jdbc.queryForObject(
                "SELECT sum(charged_output) FROM agent_model_reservations WHERE task_id=?",
                Integer.class,
                task.id()))
        .isEqualTo(16_384);
    var resumed = tasks.claim().orElseThrow();
    assertThat(budgets.remaining(resumed).modelRequests()).isEqualTo(2);
    tasks.cancel(owner, task.id());
    tasks.finish(resumed, null, "test");
  }

  @Test
  void newPolicyPermitsModelReservationsPastLegacyCeiling() {
    String owner =
        identity
            .initialize(
                "model-bound-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-bound-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("模型上限")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    try {
      for (int i = 0; i < 31; i++)
        budgets.reserveModel(lease, UUID.randomUUID().toString(), 16_384);
      assertThat(
              jdbc.queryForObject(
                  "SELECT model_requests FROM agent_runs WHERE id=?", Integer.class, lease.runId()))
          .isEqualTo(31);
    } finally {
      tasks.cancel(owner, task.id());
      tasks.finish(lease, null, "test");
    }
  }

  @Test
  void newPolicyPermitsToolReservationsPastLegacyCeiling() {
    String owner =
        identity
            .initialize(
                "tool-bound-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-bound-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("工具上限")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    try {
      for (int i = 0; i < 81; i++)
        budgets.reserveTool(lease, "search_knowledge", "call-" + i, "a".repeat(64), false, false);
      assertThat(
              jdbc.queryForObject(
                  "SELECT tool_calls FROM agent_runs WHERE id=?", Integer.class, lease.runId()))
          .isEqualTo(81);
    } finally {
      tasks.cancel(owner, task.id());
      tasks.finish(lease, null, "test");
    }
  }

  @Test
  void taskWithoutCurrentPolicyRemainsReadableButCannotBeClaimed() {
    String owner =
        identity
            .initialize(
                "old-bound-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-bound-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("旧额度")
                .executionInputs(ExecutionInputs.empty())
                .build());
    jdbc.update("DELETE FROM agent_execution_policies WHERE task_id=?", task.id());
    assertThat(conversations.snapshot(owner, conversation).tasks())
        .extracting("id")
        .contains(task.id());
    assertThat(tasks.claim().map(value -> value.taskId()).filter(task.id()::equals)).isEmpty();
    tasks.cancel(owner, task.id());
  }
}
