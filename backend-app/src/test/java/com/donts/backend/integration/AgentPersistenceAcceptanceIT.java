package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.State;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** 仅由 test_agent.py 用本次专用 TEST_DATABASE_URL 启动；缺少环境必须失败。 */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentPersistenceAcceptanceIT {
  @Autowired TaskStore tasks;
  @Autowired AgentStateStore framework;
  @Autowired IdentityApi identity;
  @Autowired JdbcTemplate jdbc;
  @Autowired com.donts.backend.knowledge.api.KnowledgeApi knowledge;
  @Autowired com.donts.backend.agent.application.material.KnowledgeMaterials materials;
  @Autowired com.donts.backend.knowledge.api.KnowledgeEditApi edits;
  @Autowired com.donts.backend.agent.application.approval.ApprovalService approvals;
  String owner;
  SessionReference session;
  static final ModelView MODEL =
      new ModelView("contract-model", "deterministic-only", "contract-v1", true, "responses");

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+"))
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
  }

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
    return value;
  }

  @BeforeEach
  void account() {
    owner =
        identity
            .initialize(
                "agent-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-contract-password-2026")
            .id();
    session = new SessionReference(owner, "a".repeat(64));
  }

  String conversation() {
    return tasks.createConversation(owner, UUID.randomUUID().toString()).id();
  }

  TaskView submit(String conversation, String operation, String goal) {
    return tasks.enqueue(session, conversation, operation, goal, MODEL);
  }

  @org.junit.jupiter.api.AfterEach
  void releaseOwnQueue() {
    jdbc.update(
        "UPDATE agent_runs SET status='blocked' WHERE task_id IN (SELECT id FROM agent_tasks WHERE owner_id=?) AND status='running'",
        owner);
    jdbc.update(
        "UPDATE agent_tasks SET status='cancelled' WHERE owner_id=? AND status IN ('queued','running','stopping','waiting_confirmation')",
        owner);
  }

  @Test
  void approvalTraceUsesAuthoritativeDecisionAndReceiptAfterLeaseEnds() {
    String c = conversation();
    TaskView task = submit(c, UUID.randomUUID().toString(), "审批执行记录");
    var lease = tasks.claim().orElseThrow();
    String itemId = UUID.randomUUID().toString();
    var item =
        com.donts.backend.agent.application.execution.dto.ExecutionItem.builder()
            .id(itemId)
            .taskId(task.id())
            .callId("approval-call")
            .kind("tool")
            .name("request_document_approval")
            .status("running")
            .preview("确认文章")
            .outputPreview("")
            .startedAt(java.time.Instant.now())
            .revision(1)
            .build();
    tasks.toolExecution(
        lease,
        new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
            item, "{}", "", false, false));
    String proposal = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO agent_proposals(id,owner_id,task_id,run_id,call_id,kind,target_id,base_revision,goal_revision,summary,digest,status,expires_at,body) VALUES(?,?,?,?,?,'document_create',?,0,1,'test','digest','pending',now()+interval '1 hour','{}')",
        proposal,
        owner,
        task.id(),
        lease.runId(),
        "approval-call",
        UUID.randomUUID().toString());
    var paused = item.toBuilder().status("unknown").revision(2).build();
    tasks.toolExecution(
        lease,
        new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
            paused, "{}", "[Awaiting external execution]", false, false));
    assertThat(tasks.events(owner, c, 0))
        .anySatisfy(
            event -> {
              assertThat(event.payload().executionItem()).isNotNull();
              assertThat(event.payload().executionItem().status())
                  .isEqualTo("waiting_confirmation");
            });
    tasks.finish(lease, null, "approval_required");
    assertThat(tasks.executionItem(owner, task.id(), itemId).item().status())
        .isEqualTo("waiting_confirmation");
    String receipt =
        "{\"action\":\"document_create\",\"targetId\":\"saved-doc\",\"operationId\":\"op\",\"revision\":1,\"resultHash\":\"hash\",\"changedBlockIds\":[]}";
    jdbc.update(
        "UPDATE agent_proposals SET status='applied',receipt=?::jsonb WHERE id=?",
        receipt,
        proposal);
    var detail = tasks.executionItem(owner, task.id(), itemId);
    assertThat(detail.item().status()).isEqualTo("completed");
    assertThat(detail.output()).contains("saved-doc", "document_create", "revision");
    assertThat(detail.item().errorCode()).isNull();
    assertThat(tasks.executionItems(owner, task.id(), null).items().getFirst())
        .isEqualTo(detail.item());
    for (String status : java.util.List.of("rejected", "expired", "cancelled", "conflicted")) {
      jdbc.update("UPDATE agent_proposals SET status=?,receipt=NULL WHERE id=?", status, proposal);
      assertThat(tasks.executionItem(owner, task.id(), itemId).item().status())
          .isEqualTo("rejected");
      assertThat(tasks.executionItem(owner, task.id(), itemId).output()).contains(status);
    }
    jdbc.update("UPDATE agent_proposals SET status='unknown' WHERE id=?", proposal);
    assertThat(tasks.executionItem(owner, task.id(), itemId).item().status()).isEqualTo("unknown");
    jdbc.update("UPDATE agent_proposals SET goal_revision=2 WHERE id=?", proposal);
    assertThat(tasks.executionItem(owner, task.id(), itemId).item().status()).isEqualTo("unknown");
    assertThat(tasks.executionItem(owner, task.id(), itemId).output())
        .isEqualTo("[Awaiting external execution]");
  }

  @Test
  void executionHistoryIsOwnerScopedPagedFencedAndSurvivesResync() {
    String c = conversation();
    TaskView admitted = submit(c, UUID.randomUUID().toString(), "执行时间线");
    var lease = tasks.claim().orElseThrow();
    tasks.reserveModel(lease);
    tasks.delta(lease, "早前说明。");
    tasks.reserveModel(lease);
    tasks.delta(lease, "当前回答。");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().currentText()).isEqualTo("当前回答。");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().partialText()).isEqualTo("早前说明。当前回答。");
    String last = null;
    for (int n = 0; n < 23; n++) {
      String id = UUID.randomUUID().toString();
      var item =
          com.donts.backend.agent.application.execution.dto.ExecutionItem.builder()
              .id(id)
              .taskId(admitted.id())
              .callId("call-" + n)
              .kind("tool")
              .name("search_knowledge")
              .status("running")
              .preview("MySQL")
              .outputPreview("")
              .startedAt(java.time.Instant.now())
              .revision(1)
              .build();
      tasks.toolExecution(
          lease,
          new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
              item, "{\"query\":\"MySQL\"}", "", false, false));
      if (n == 0) {
        var ended =
            item.toBuilder().status("needs_correction").outputPreview("更换关键词").revision(2).build();
        var detail =
            new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
                ended, "{\"query\":\"MySQL\"}", "large-result-body", false, false);
        tasks.toolExecution(lease, detail);
        long sequence = tasks.snapshot(owner, c).sequence();
        tasks.toolExecution(lease, detail);
        tasks.toolExecution(
            lease,
            new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
                item, "", "", false, false));
        assertThat(tasks.snapshot(owner, c).sequence()).isEqualTo(sequence);
        assertThat(tasks.executionItem(owner, admitted.id(), id).item().status())
            .isEqualTo("needs_correction");
      }
      last = id;
    }
    var page = tasks.executionItems(owner, admitted.id(), null);
    assertThat(page.items()).hasSize(20);
    assertThat(tasks.executionItems(owner, admitted.id(), page.nextCursor()).items()).hasSize(3);
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(page))
        .doesNotContain("large-result-body");
    assertThat(tasks.events(owner, c, 0))
        .anySatisfy(event -> assertThat(event.payload().executionItem()).isNotNull());
    String itemId = last;
    assertThatThrownBy(() -> tasks.executionItem("other-owner", admitted.id(), itemId))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> tasks.executionItems("other-owner", admitted.id(), null))
        .isInstanceOf(BusinessException.class);
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    assertThat(tasks.executionItem(owner, admitted.id(), itemId).item().status())
        .isEqualTo("unknown");
    var pending = tasks.executionItem(owner, admitted.id(), itemId);
    assertThatThrownBy(() -> tasks.toolExecution(lease, pending))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void conversationAttentionHasPreciseOwnerScopedTaskAndActionableProposalTargets() {
    String c = conversation();
    var first = submit(c, UUID.randomUUID().toString(), "待执行");
    String queued = com.donts.backend.common.json.JsonUtils.toJson(tasks.conversations(owner));
    assertThat(queued).contains("\"attention\"").contains("\"taskId\":\"" + first.id() + "\"");
    assertThat(queued).doesNotContain("completedTasks", "pendingApprovals", "activeTasks");
    var lease = tasks.claim().orElseThrow();
    jdbc.update("UPDATE agent_tasks SET status='waiting_confirmation' WHERE id=?", first.id());
    String valid = UUID.randomUUID().toString();
    for (String status : java.util.List.of("pending", "executing", "unknown")) {
      String id = status.equals("pending") ? valid : UUID.randomUUID().toString();
      jdbc.update(
          "INSERT INTO agent_proposals(id,owner_id,task_id,run_id,call_id,kind,target_id,base_revision,goal_revision,summary,digest,status,expires_at,body) VALUES(?,?,?,?,?,'document_create',?,0,1,?,'digest',?,now()+interval '1 hour','{}')",
          id,
          owner,
          first.id(),
          lease.runId(),
          id,
          UUID.randomUUID().toString(),
          status,
          status);
    }
    String current =
        com.donts.backend.common.json.JsonUtils.toJson(tasks.snapshot(owner, c).conversation());
    assertThat(current).contains(valid).contains("\"kind\":\"approval\"");
    assertThat(current).doesNotContain("executing", "unknown");
    jdbc.update(
        "UPDATE agent_proposals SET expires_at=now()-interval '1 second' WHERE id=?", valid);
    assertThat(
            com.donts.backend.common.json.JsonUtils.toJson(tasks.snapshot(owner, c).conversation()))
        .doesNotContain(valid);
    jdbc.update(
        "UPDATE agent_proposals SET expires_at=now()+interval '1 hour',goal_revision=2 WHERE id=?",
        valid);
    assertThat(
            com.donts.backend.common.json.JsonUtils.toJson(tasks.snapshot(owner, c).conversation()))
        .doesNotContain(valid);
    jdbc.update("UPDATE agent_tasks SET status='completed' WHERE id=?", first.id());
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(tasks.conversations(owner)))
        .doesNotContain(first.id());
    assertThat(tasks.conversations(UUID.randomUUID().toString())).isEmpty();
  }

  @Test
  void unifiedTaskCompletesWithoutRubricOrReceiptsAndDoesNotResolveKind() {
    String c = conversation();
    String op = UUID.randomUUID().toString();
    var task = tasks.enqueue(session, c, op, "统一任务", MODEL, TaskKind.AGENT, java.util.List.of());
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.kind().getCode()).isEqualTo("agent");
    tasks.finish(lease, "直接回答即可完成", null);
    var saved = tasks.snapshot(owner, c).tasks().getFirst();
    assertThat(saved.status()).isEqualTo("completed");
    assertThat(saved.rubric()).isNull();
    assertThat(
            tasks
                .admitted(owner, c, op, "统一任务", TaskKind.AGENT, java.util.List.of())
                .orElseThrow()
                .id())
        .isEqualTo(task.id());
    assertThat(tasks.events(owner, c, 0)).noneMatch(e -> e.kind().equals("kind_resolved"));
  }

  @Test
  void concurrentIdempotentAdmissionAndOwnerIsolation() {
    String c = conversation();
    String operation = UUID.randomUUID().toString();
    var first = CompletableFuture.supplyAsync(() -> submit(c, operation, "中文目标"));
    var second = CompletableFuture.supplyAsync(() -> submit(c, operation, "中文目标"));
    assertThat(first.join().id()).isEqualTo(second.join().id());
    assertThat(tasks.snapshot(owner, c).tasks()).hasSize(1);
    assertThatThrownBy(() -> submit(c, operation, "其他目标"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThatThrownBy(() -> tasks.snapshot("outsider", c)).isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> tasks.events("outsider", c, 0)).isInstanceOf(BusinessException.class);
    String firstTaskId = first.join().id();
    assertThatThrownBy(() -> tasks.cancel("outsider", firstTaskId))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void durableBudgetAndFencingRejectThirteenthRequestAndStaleFrameworkWrites() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "budget");
    var lease = tasks.claim().orElseThrow();
    for (int i = 0; i < 12; i++) tasks.reserveModel(lease);
    assertThatThrownBy(() -> tasks.reserveModel(lease))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.AGENT_BUDGET_EXHAUSTED));
    var guarded = new FencedAgentStateStore(framework, tasks, lease);
    guarded.save(owner, lease.runId(), "contract", new TextState("持久内容"));
    assertThat(
            framework.get(owner, lease.taskId(), "contract", TextState.class).orElseThrow().text())
        .isEqualTo("持久内容");
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    String expiredRunId = lease.runId();
    TextState staleState = new TextState("旧执行");
    assertThatThrownBy(() -> guarded.saveIfVersion(owner, expiredRunId, "contract", staleState, 1))
        .isInstanceOf(BusinessException.class);
    tasks.finish(lease, "不得提交", null);
    tasks.recoverExpired();
    var restored = tasks.snapshot(owner, c).tasks().getFirst();
    assertThat(restored.status()).isEqualTo("blocked");
    assertThat(restored.answer()).isNull();
    assertThat(restored.modelRequests()).isEqualTo(12);
    assertThat(restored.blocker()).isEqualTo("execution_interrupted");
  }

  @Test
  void stopWaitsForExecutionAndQueueCannotChangeGoalOrOverwriteResult() {
    String c = conversation();
    var first = submit(c, UUID.randomUUID().toString(), "原始目标");
    var lease = tasks.claim().orElseThrow();
    tasks.delta(lease, "片段");
    var queued = submit(c, UUID.randomUUID().toString(), "后续目标");
    assertThat(tasks.claim()).isEmpty();
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().goal()).isEqualTo("原始目标");
    assertThat(tasks.cancel(owner, first.id()).status()).isEqualTo("stopping");
    tasks.finish(lease, "迟到回答", null);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("cancelled");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().partialText()).isEqualTo("片段");
    var next = tasks.claim().orElseThrow();
    assertThat(next.taskId()).isEqualTo(queued.id());
    tasks.finish(next, "正式回答", null);
    tasks.finish(lease, "旧执行", null);
    assertThat(tasks.snapshot(owner, c).tasks().getLast().answer()).isEqualTo("正式回答");
  }

  @Test
  void resultCheckAndReplayAreAtomicAndCursorExpiryRequestsSnapshot() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "问题");
    var lease = tasks.claim().orElseThrow();
    tasks.delta(lease, "中");
    tasks.delta(lease, "文");
    var before = tasks.snapshot(owner, c);
    tasks.finish(lease, "中文", null);
    var after = tasks.snapshot(owner, c);
    assertThat(after.tasks().getFirst().status()).isEqualTo("completed");
    assertThat(tasks.events(owner, c, before.sequence()))
        .extracting(AgentEventView::kind)
        .containsExactly("result");
    assertThat(
            jdbc.queryForObject(
                "SELECT completion_check->>'policy' FROM agent_task_results WHERE task_id=?",
                String.class,
                lease.taskId()))
        .isEqualTo("answer_presence_v1");
    long futureSequence = after.sequence() + 1;
    assertThatThrownBy(() -> tasks.events(owner, c, futureSequence))
        .isInstanceOf(BusinessException.class);
    jdbc.update(
        "UPDATE agent_events SET expires_at=now()-interval '1 second' WHERE conversation_id=? AND kind='message_delta'",
        c);
    assertThatThrownBy(() -> tasks.events(owner, c, 0))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.AGENT_RESYNC_REQUIRED));
    jdbc.update(
        "DELETE FROM agent_events WHERE conversation_id=? AND sequence<=?", c, before.sequence());
    assertThatThrownBy(() -> tasks.events(owner, c, 0))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.AGENT_RESYNC_REQUIRED));
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().answer()).isEqualTo("中文");
  }

  @Test
  void queuedTaskFreezesSuccessfulPreviousAnswerOnlyWhenClaimed() {
    String c = conversation();
    var first = submit(c, UUID.randomUUID().toString(), "我叫小明");
    var active = tasks.claim().orElseThrow();
    var queued = submit(c, UUID.randomUUID().toString(), "我刚才叫什么");
    tasks.finish(active, "你叫小明", null);
    var next = tasks.claim().orElseThrow();
    assertThat(next.taskId()).isEqualTo(queued.id());
    assertThat(next.history().exchanges())
        .singleElement()
        .satisfies(
            exchange -> {
              assertThat(exchange.taskId()).isEqualTo(first.id());
              assertThat(exchange.question()).isEqualTo("我叫小明");
              assertThat(exchange.answer()).isEqualTo("你叫小明");
            });
    assertThat(
            jdbc.queryForObject(
                "SELECT context_json->0->>'answer' FROM agent_runs WHERE id=?",
                String.class,
                next.runId()))
        .isEqualTo("你叫小明");
    tasks.finish(next, "小明", null);
  }

  @Test
  void noAnswerOrPersistenceFailureNeverCompletesTask() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "问题");
    var lease = tasks.claim().orElseThrow();
    tasks.finish(lease, "", null);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("blocked");
    String c2 = conversation();
    submit(c2, UUID.randomUUID().toString(), "回滚");
    var next = tasks.claim().orElseThrow();
    jdbc.execute(
        "CREATE FUNCTION agent_test_reject_result() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test only'; END $$");
    jdbc.execute(
        "CREATE TRIGGER agent_test_reject_result BEFORE INSERT ON agent_task_results FOR EACH ROW EXECUTE FUNCTION agent_test_reject_result()");
    try {
      assertThatThrownBy(() -> tasks.finish(next, "回答", null)).isInstanceOf(RuntimeException.class);
      assertThat(tasks.snapshot(owner, c2).tasks().getFirst().status()).isEqualTo("running");
      assertThat(
              jdbc.queryForObject(
                  "SELECT count(*) FROM agent_task_results WHERE task_id=?",
                  Integer.class,
                  next.taskId()))
          .isZero();
    } finally {
      jdbc.execute("DROP TRIGGER agent_test_reject_result ON agent_task_results");
      jdbc.execute("DROP FUNCTION agent_test_reject_result()");
      tasks.finish(next, null, "test_finished");
    }
  }

  @Test
  void steeringIsRevisionedIdempotentAndRetainsAuthorizationBudget() {
    String c = conversation();
    var original = submit(c, UUID.randomUUID().toString(), "研究原始目标");
    var lease = tasks.claim().orElseThrow();
    tasks.reserveModel(lease);
    String operation = UUID.randomUUID().toString();
    var steered = tasks.steer(session, original.id(), operation, 1, "只分析风险");
    assertThat(steered.goalRevision()).isEqualTo(2);
    assertThat(tasks.steer(session, original.id(), operation, 1, "只分析风险").goalRevision())
        .isEqualTo(2);
    assertThatThrownBy(() -> tasks.delta(lease, "旧目标输出")).isInstanceOf(BusinessException.class);
    tasks.finish(lease, "旧目标结果", null);
    var next = tasks.claim().orElseThrow();
    assertThat(next.taskId()).isEqualTo(original.id());
    assertThat(next.goalRevision()).isEqualTo(2);
    assertThat(next.goal()).contains("研究原始目标", "只分析风险");
    for (int n = 0; n < 11; n++) tasks.reserveModel(next);
    assertThatThrownBy(() -> tasks.reserveModel(next)).isInstanceOf(BusinessException.class);
    tasks.finish(next, "新版结果", null);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().answer()).isEqualTo("新版结果");
    String completedTaskId = original.id();
    String lateSteeringOperation = UUID.randomUUID().toString();
    assertThatThrownBy(
            () -> tasks.steer(session, completedTaskId, lateSteeringOperation, 2, "迟到引导"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void explicitResumePreservesTaskIdentityAndCumulativeUsageButNewAuthorizationIsIdempotent() {
    String c = conversation();
    var original = submit(c, UUID.randomUUID().toString(), "恢复目标");
    var lease = tasks.claim().orElseThrow();
    tasks.reserveModel(lease);
    tasks.delta(lease, "中断内容");
    new FencedAgentStateStore(framework, tasks, lease)
        .save(owner, lease.runId(), "checkpoint", new TextState("框架断点"));
    tasks.finish(lease, null, "execution_interrupted");
    String operation = UUID.randomUUID().toString();
    SessionReference outsiderSession = new SessionReference("outsider", "x");
    String interruptedTaskId = original.id();
    assertThatThrownBy(() -> tasks.resume(outsiderSession, interruptedTaskId, operation, 1))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.resume(session, original.id(), operation, 1).status()).isEqualTo("queued");
    assertThat(tasks.resume(session, original.id(), operation, 1).id()).isEqualTo(original.id());
    var resumed = tasks.claim().orElseThrow();
    assertThat(resumed.taskId()).isEqualTo(original.id());
    assertThat(resumed.previousOutput()).contains("中断内容");
    var recovered =
        new FencedAgentStateStore(framework, tasks, resumed)
            .get(owner, resumed.runId(), "checkpoint", TextState.class)
            .orElseThrow();
    assertThat(recovered.text()).isEqualTo("框架断点");
    FencedAgentStateStore expiredStore = new FencedAgentStateStore(framework, tasks, lease);
    String expiredRunId = lease.runId();
    TextState staleState = new TextState("旧worker");
    assertThatThrownBy(() -> expiredStore.save(owner, expiredRunId, "checkpoint", staleState))
        .isInstanceOf(BusinessException.class);
    for (int n = 0; n < 12; n++) tasks.reserveModel(resumed);
    tasks.finish(resumed, "最终结果", null);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().modelRequests()).isEqualTo(13);
  }

  @Test
  void toolBudgetIsDurableAndExpiredWorkerCannotRecordMaterialsOrPlan() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "知识工具");
    var lease = tasks.claim().orElseThrow();
    for (int n = 0; n < 32; n++) tasks.reserveTool(lease, "search_knowledge");
    assertThatThrownBy(() -> tasks.reserveTool(lease, "read_document"))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().toolCalls()).isEqualTo(32);
    tasks.plan(lease, "- 阅读资料\n- 核对结果");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().plan()).contains("核对结果");
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    assertThatThrownBy(() -> tasks.plan(lease, "旧计划")).isInstanceOf(BusinessException.class);
  }

  @Test
  void frozenOwnedMaterialSurvivesArticleChangeAndCompletionRequiresActualReading() {
    var content = knowledge.parseMarkdown("原始知识正文", java.util.List.of()).content();
    var doc =
        knowledge.createDocument(owner, UUID.randomUUID().toString(), "研究资料", content, null, null);
    String c = conversation();
    var task =
        tasks.enqueue(
            session,
            c,
            UUID.randomUUID().toString(),
            "研究问题",
            MODEL,
            TaskKind.RESEARCH,
            java.util.List.of(materials.freeze(owner, doc.id())));
    var lease = tasks.claim().orElseThrow();
    var frozen = task.materials().getFirst();
    String taskId = task.id();
    String materialId = frozen.id();
    String documentId = doc.id();
    assertThatThrownBy(() -> tasks.readMaterial("outsider", taskId, materialId))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> materials.freeze("outsider", documentId))
        .isInstanceOf(BusinessException.class);
    knowledge.saveDocument(
        owner,
        doc.id(),
        doc.revision(),
        doc.title(),
        knowledge.parseMarkdown("新的正文", java.util.List.of()).content());
    var page = materials.read(lease, doc.id(), 0);
    assertThat(page.material().revision()).isEqualTo(doc.revision());
    assertThat(page.text()).contains("原始知识正文").doesNotContain("新的正文");
    tasks.plan(lease, "核对资料并综合结论");
    tasks.rubric(lease, new RubricCheck(true, true, true, java.util.List.of()));
    tasks.finish(lease, "研究结论 [来源](dontskb-material:" + frozen.id() + ")；未核验外网。", null);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("completed");
    String c2 = conversation();
    var notRead =
        tasks.enqueue(
            session,
            c2,
            UUID.randomUUID().toString(),
            "不得编造阅读",
            MODEL,
            TaskKind.RESEARCH,
            java.util.List.of(materials.freeze(owner, doc.id())));
    var second = tasks.claim().orElseThrow();
    tasks.plan(second, "计划");
    tasks.rubric(second, new RubricCheck(true, true, true, java.util.List.of()));
    tasks.finish(
        second, "伪造依据 [来源](dontskb-material:" + notRead.materials().getFirst().id() + ")", null);
    assertThat(tasks.snapshot(owner, c2).tasks().getFirst().status()).isEqualTo("blocked");
  }

  @Test
  void queuedEditingIsRevisionedAndStaleActionsCannotChangeNewGoal() {
    String c = conversation();
    var task = submit(c, UUID.randomUUID().toString(), "原始排队");
    String operation = UUID.randomUUID().toString();
    var edited = tasks.edit(session, task.id(), operation, 1, "编辑后的目标");
    assertThat(edited.goalRevision()).isEqualTo(2);
    assertThat(tasks.edit(session, task.id(), operation, 1, "编辑后的目标").goal()).isEqualTo("编辑后的目标");
    String taskId = task.id();
    String staleEditingOperation = UUID.randomUUID().toString();
    assertThatThrownBy(() -> tasks.edit(session, taskId, staleEditingOperation, 1, "旧目标"))
        .isInstanceOf(BusinessException.class);
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.goal()).isEqualTo("编辑后的目标");
  }

  @Test
  void publicKnowledgeEditsKeepBlockIdentityAndExposeImmutableSuccessfulOperationReceipt() {
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "待修改文章",
            knowledge.parseMarkdown("旧正文", java.util.List.of()).content(),
            null,
            null);
    var tree =
        com.donts.backend.common.json.JsonUtils.fromJson(
            com.donts.backend.common.json.JsonUtils.toJson(doc.content()), java.util.Map.class);
    var editor = (java.util.Map<?, ?>) tree.get("editor");
    var first = (java.util.Map<?, ?>) ((java.util.List<?>) editor.get("content")).getFirst();
    String block = (String) ((java.util.Map<?, ?>) first.get("attrs")).get("blockId");
    var plan =
        new com.donts.backend.knowledge.api.edit.ContentEditPlan(
            UUID.randomUUID().toString(),
            doc.revision(),
            null,
            java.util.List.of(
                new com.donts.backend.knowledge.api.edit.ContentEditOperation.Text(
                    block, "旧正文", "新正文", 1)));
    var preview = edits.preview(owner, doc.id(), plan);
    assertThat(knowledge.renderMarkdown(preview.candidate().content()).markdown()).contains("新正文");
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(preview.candidate().content()))
        .contains(block);
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision());
    var result =
        edits.commit(
            owner,
            doc.id(),
            new com.donts.backend.knowledge.api.edit.CommitContentEdit(
                plan, preview.preview().digest()));
    assertThat(result.revision()).isEqualTo(doc.revision() + 1);
    assertThat(edits.receipt(owner, doc.id(), plan.operationId()).orElseThrow().revision())
        .isEqualTo(result.revision());
    String documentId = doc.id();
    String operationId = plan.operationId();
    assertThatThrownBy(() -> edits.receipt("outsider", documentId, operationId))
        .isInstanceOf(BusinessException.class);
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {"edit", "agent"})
  void immutableProposalWaitsForHumanAndConfirmationHasOneAtomicReceipt(String kind) {
    liveSession();
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "审批文章",
            knowledge.parseMarkdown("原始文字", java.util.List.of()).content(),
            null,
            null);
    String c = conversation();
    var task =
        tasks.enqueue(
            session,
            c,
            UUID.randomUUID().toString(),
            "改为新标题",
            MODEL,
            TaskKind.fromCode(kind),
            java.util.List.of());
    var lease = tasks.claim().orElseThrow();
    var plan =
        new com.donts.backend.knowledge.api.edit.ContentEditPlan(
            UUID.randomUUID().toString(), doc.revision(), "提案标题", java.util.List.of());
    var proposal = approvals.prepareEdit(lease, "call-one", doc.id(), plan);
    assertThat(knowledge.readSnapshot(owner, doc.id()).title()).isEqualTo("审批文章");
    assertThat(approvals.prepareEdit(lease, "call-one", doc.id(), plan).id())
        .isEqualTo(proposal.id());
    tasks.finish(lease, null, "approval_required");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status())
        .isEqualTo("waiting_confirmation");
    assertThat(tasks.claim()).isEmpty();
    assertThat(tasks.snapshot(owner, c).conversation().attention())
        .anyMatch(a -> proposal.id().equals(a.proposalId()));
    var receipt =
        approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    assertThat(receipt.status()).isEqualTo("applied");
    assertThat(tasks.snapshot(owner, c).conversation().attention())
        .noneMatch(a -> proposal.id().equals(a.proposalId()));
    assertThat(approvals.inspect(owner, proposal.id()).receipt()).isNotNull();
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision() + 1);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("queued");
    var checking = tasks.claim().orElseThrow();
    assertThat(checking.taskId()).isEqualTo(task.id());
    tasks.finish(checking, "仅执行首个提案不能代表目标已完成", null);
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status())
        .isEqualTo(kind.equals("agent") ? "completed" : "blocked");
    assertThat(
            approvals
                .confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest())
                .receipt())
        .isEqualTo(receipt.receipt());
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision() + 1);
    String proposalId = proposal.id();
    assertThatThrownBy(() -> approvals.inspect("outsider", proposalId))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void articleConflictAndCancellationNeverRewriteProposalOrCommitUnapprovedContent() {
    liveSession();
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "原标题",
            knowledge.parseMarkdown("正文", java.util.List.of()).content(),
            null,
            null);
    String c = conversation();
    tasks.enqueue(
        session, c, UUID.randomUUID().toString(), "改标题", MODEL, TaskKind.EDIT, java.util.List.of());
    var lease = tasks.claim().orElseThrow();
    var plan =
        new com.donts.backend.knowledge.api.edit.ContentEditPlan(
            UUID.randomUUID().toString(), doc.revision(), "候选", java.util.List.of());
    var proposal = approvals.prepareEdit(lease, "conflict", doc.id(), plan);
    tasks.finish(lease, null, "approval_required");
    knowledge.saveDocument(owner, doc.id(), doc.revision(), "别人已保存", doc.content());
    var conflict =
        approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    assertThat(conflict.status()).isEqualTo("conflicted");
    assertThat(conflict.receipt()).isNull();
    assertThat(knowledge.readSnapshot(owner, doc.id()).title()).isEqualTo("别人已保存");
    assertThat(approvals.inspect(owner, proposal.id()).digest()).isEqualTo(proposal.digest());
    String second = conversation();
    tasks.enqueue(
        session,
        second,
        UUID.randomUUID().toString(),
        "另一个修改",
        MODEL,
        TaskKind.EDIT,
        java.util.List.of());
    var another = tasks.claim().orElseThrow();
    var pending =
        approvals.prepareEdit(
            another,
            "cancel",
            doc.id(),
            new com.donts.backend.knowledge.api.edit.ContentEditPlan(
                UUID.randomUUID().toString(), 2, "不应提交", java.util.List.of()));
    tasks.finish(another, null, "approval_required");
    tasks.cancel(owner, another.taskId());
    assertThat(approvals.inspect(owner, pending.id()).status()).isEqualTo("cancelled");
    String pendingProposalId = pending.id();
    String pendingDigest = pending.digest();
    String cancelledConfirmationOperation = UUID.randomUUID().toString();
    assertThatThrownBy(
            () ->
                approvals.confirm(
                    session, pendingProposalId, cancelledConfirmationOperation, pendingDigest))
        .isInstanceOf(BusinessException.class);
    assertThat(knowledge.readSnapshot(owner, doc.id()).title()).isEqualTo("别人已保存");
  }

  @Test
  void steeringAnEditStartsFreshNativeIntentWithoutLosingPriorBudgetOrCheckpoint() {
    String c = conversation();
    var task =
        tasks.enqueue(
            session,
            c,
            UUID.randomUUID().toString(),
            "旧编辑目标",
            MODEL,
            TaskKind.EDIT,
            java.util.List.of());
    var old = tasks.claim().orElseThrow();
    tasks.reserveModel(old);
    var oldStore = new FencedAgentStateStore(framework, tasks, old);
    oldStore.save(owner, old.runId(), "intent", new TextState("过时的编辑工具调用"));
    tasks.steer(session, task.id(), UUID.randomUUID().toString(), 1, "新的明确修改要求");
    tasks.finish(old, null, "execution_stopped");
    var next = tasks.claim().orElseThrow();
    assertThat(next.goalRevision()).isEqualTo(2);
    var currentStore = new FencedAgentStateStore(framework, tasks, next);
    assertThat(currentStore.get(owner, next.runId(), "intent", TextState.class)).isEmpty();
    assertThat(framework.get(owner, task.id(), "intent", TextState.class).orElseThrow().text())
        .contains("过时");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().modelRequests()).isEqualTo(1);
    String oldRunId = old.runId();
    TextState staleState = new TextState("不得写入");
    assertThatThrownBy(() -> oldStore.save(owner, oldRunId, "intent", staleState))
        .isInstanceOf(BusinessException.class);
  }

  @Autowired com.donts.backend.agent.application.capture.port.CaptureGrantStore captureGrants;
  @Autowired com.donts.backend.capture.api.CaptureAgentApi captures;

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(strings = {"collect", "agent"})
  void captureGrantIsDeviceScopedRevocableAndReceiptIsAtomicWithCaptureCreation(String kind) {
    liveSession();
    String c = conversation();
    String grant = UUID.randomUUID().toString();
    captureGrants.grant(session, c, grant, 600);
    tasks.enqueue(
        session,
        c,
        UUID.randomUUID().toString(),
        "收集想法",
        MODEL,
        TaskKind.fromCode(kind),
        java.util.List.of());
    var lease = tasks.claim().orElseThrow();
    var note = captures.validateNote("想法", "未发布条目原文");
    var proposal = approvals.prepareCapture(lease, "capture-one", note);
    assertThat(approvals.tryAutoCapture(lease, proposal.id())).isTrue();
    var applied = approvals.inspect(owner, proposal.id());
    assertThat(applied.status()).isEqualTo("applied");
    assertThat(captures.read(owner, applied.receipt().targetId()).text()).isEqualTo(note.text());
    assertThat(approvals.tryAutoCapture(lease, proposal.id())).isTrue();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM captures WHERE owner_id=? AND source='agent'",
                Integer.class,
                owner))
        .isEqualTo(1);
    captureGrants.revoke(session, grant);
    var next = approvals.prepareCapture(lease, "capture-two", note);
    assertThat(approvals.tryAutoCapture(lease, next.id())).isFalse();
    tasks.finish(lease, null, "approval_required");
    assertThat(tasks.snapshot(owner, c).tasks().getFirst().status())
        .isEqualTo("waiting_confirmation");
    var receipt =
        approvals.confirm(session, next.id(), UUID.randomUUID().toString(), next.digest());
    assertThat(receipt.receipt().action()).isEqualTo("capture_note");
    SessionReference outsiderSession = new SessionReference("outsider", session.digest());
    assertThatThrownBy(() -> captureGrants.list(outsiderSession, c))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void captureGrantCannotBeAddedAfterAdmissionOrInheritedFromAnotherDevice() {
    liveSession();
    String c = conversation();
    tasks.enqueue(
        session,
        c,
        UUID.randomUUID().toString(),
        "新建条目",
        MODEL,
        TaskKind.COLLECT,
        java.util.List.of());
    captureGrants.grant(session, c, UUID.randomUUID().toString(), 600);
    var lease = tasks.claim().orElseThrow();
    var proposal = approvals.prepareCapture(lease, "late-grant", captures.validateNote(null, "内容"));
    assertThat(approvals.tryAutoCapture(lease, proposal.id())).isFalse();
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    String proposalId = proposal.id();
    assertThatThrownBy(() -> approvals.tryAutoCapture(lease, proposalId))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM captures WHERE owner_id=?", Integer.class, owner))
        .isZero();
  }

  @Autowired com.donts.backend.agent.application.memory.port.PersonalMemoryStore personalMemory;

  @Test
  void personalMemoryIsOwnerScopedCasCorrectableAndRevocationRedactsOldReceipts() {
    String c = conversation(), op = UUID.randomUUID().toString();
    assertThat(personalMemory.context(owner)).isEmpty();
    var original = personalMemory.save(owner, op, null, 0, "偏好中文回答", c);
    assertThat(personalMemory.save(owner, op, null, 0, "偏好中文回答", c)).isEqualTo(original);
    assertThat(personalMemory.settings(owner, UUID.randomUUID().toString(), 1, true).enabled())
        .isTrue();
    assertThat(personalMemory.context(owner)).contains("偏好中文回答");
    String staleMemoryOperation = UUID.randomUUID().toString();
    String memoryId = original.id();
    assertThatThrownBy(
            () -> personalMemory.save(owner, staleMemoryOperation, memoryId, 2, "更正", null))
        .isInstanceOf(BusinessException.class);
    var corrected =
        personalMemory.save(owner, UUID.randomUUID().toString(), original.id(), 1, "偏好简洁回答", null);
    assertThat(personalMemory.context(owner)).doesNotContain("偏好中文回答").contains("偏好简洁回答");
    assertThat(personalMemory.list("outsider")).isEmpty();
    var deleted =
        personalMemory.revoke(
            owner, UUID.randomUUID().toString(), original.id(), corrected.revision());
    assertThat(deleted.content()).isEmpty();
    assertThat(personalMemory.context(owner)).isEmpty();
    assertThat(personalMemory.save(owner, op, null, 0, "偏好中文回答", c).content()).isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_operations WHERE owner_id=? AND result::text LIKE '%偏好%'",
                Integer.class, owner))
        .isZero();
  }

  private void liveSession() {
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    try {
      session =
          new SessionReference(
              owner,
              java.util.HexFormat.of()
                  .formatHex(
                      java.security.MessageDigest.getInstance("SHA-256")
                          .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
    } catch (java.security.NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  public record TextState(String text) implements State {}
}
