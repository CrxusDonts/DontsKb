package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentExternalActionAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  /**
   * 记录锁竞态中启动的操作，清理前等待其完成，避免跨测试遗留数据库操作。
   */
  final List<CompletableFuture<Void>> inFlight = new ArrayList<>();

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired TaskBudgetStore budgets;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired McpConnectionStore connections;
  @Autowired ExternalActionStore external;
  @Autowired ApprovalStore proposals;
  @Autowired ApprovalService approvalService;
  @Autowired IdentityApi identity;
  @Autowired McpGateway gateway;
  @Autowired JdbcTemplate jdbc;
  @Autowired PlatformTransactionManager transactions;
  SessionReference session;
  RunLease task;
  ProposalSummary proposal;
  String connection;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry r) {
    AgentPersistenceAcceptanceIT.environment(r);
  }

  String op() {
    return UUID.randomUUID().toString();
  }

  @BeforeEach
  void setup() throws Exception {
    String owner =
        identity.initialize("act-" + op().substring(0, 12), "isolated-contract-password-2026").id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    session =
        new SessionReference(
            owner,
            HexFormat.of()
                .formatHex(
                    java.security.MessageDigest.getInstance("SHA-256")
                        .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
    var c = connections.create(session, op(), "内容服务", "actions", "synthetic-mcp-only");
    connection = c.id();
    connections.probe(session, connection);
    var grant = connections.grant(session, connection, op(), "publish_note", 3600);
    assertThat(grant.resourceScope()).isEqualTo("proposal-only-connection");
    String conversation = conversations.createConversation(owner, op()).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(op())
            .goal("外部正式操作")
            .build());
    task = tasks.claim().orElseThrow();
    var content =
        gateway.actionContent(
            connections.resolveAction(task, connection, "publish_note"),
            "publish_note",
            Map.of("resourceId", "test-note", "baseRevision", 2, "text", "只供本次隔离测试"));
    proposal = external.prepare(task, "native-action", content);
    tasks.finish(task, null, "approval_required");
  }

  @Test
  void unifiedTaskPreparesExternalActionWithoutDispatchBeforeApproval() {
    assertThat(task.taskId()).isNotBlank();
    assertThat(task.goalRevision()).isEqualTo(1L);
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("pending");
    assertThat(external.claim()).isEmpty();
    external.approve(session, proposal.id(), op(), proposal.digest());
    assertThat(external.claim()).isPresent();
  }

  @AfterEach
  void release() throws TimeoutException {
    try {
      for (CompletableFuture<Void> future : inFlight) {
        try {
          future.get(10, TimeUnit.SECONDS);
        } catch (ExecutionException failure) {
          // 授权被取消或租约失效是本类竞态测试明确断言的业务拒绝，其他失败必须暴露。
          assertThat(failure.getCause()).isInstanceOf(BusinessException.class);
        } catch (InterruptedException failure) {
          Thread.currentThread().interrupt();
          throw new IllegalStateException("等待外部操作清理时被中断", failure);
        }
      }
    } finally {
      if (session != null) {
        jdbc.update(
            "UPDATE agent_runs SET status='blocked' WHERE task_id IN (SELECT id FROM agent_tasks WHERE owner_id=?) AND status='running'",
            session.ownerId());
        jdbc.update(
            "UPDATE agent_tasks SET status='cancelled' WHERE owner_id=? AND status IN ('queued','running','waiting_confirmation','stopping')",
            session.ownerId());
      }
    }
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(
      strings = {"tool_calls=512", "active_millis=3540001"})
  void exhaustedApprovedWriteIsRejectedWithoutVerificationAndCanBeResumed(String exhaustion) {
    external.approve(session, proposal.id(), op(), proposal.digest());
    jdbc.update("UPDATE agent_runs SET " + exhaustion + " WHERE id=?", task.runId());
    assertThat(external.claim()).isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT write_reserved_millis FROM agent_external_operations WHERE proposal_id=?",
                Long.class,
                proposal.id()))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT write_started_at IS NULL FROM agent_external_operations WHERE proposal_id=?",
                Boolean.class,
                proposal.id()))
        .isTrue();
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("rejected");
    assertThat(
            jdbc.queryForObject(
                "SELECT receipt->>'reason' FROM agent_external_operations WHERE proposal_id=?",
                String.class,
                proposal.id()))
        .isEqualTo("budget_exhausted_before_dispatch");
    var blocked =
        conversations.snapshot(session.ownerId(), task.conversationId()).tasks().getFirst();
    assertThat(blocked.status()).isEqualTo("blocked");
    assertThat(blocked.blocker()).isEqualTo("budget_exhausted_before_dispatch");
    external.reconcile(session, proposal.id(), op(), proposal.digest());
    assertThat(external.claim()).isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT verification_requests FROM agent_external_operations WHERE proposal_id=?",
                Integer.class,
                proposal.id()))
        .isZero();
    assertThat(approvalService.reject(session, proposal.id(), op(), proposal.digest()).status())
        .isEqualTo("rejected");
    assertThat(tasks.resume(session, task.taskId(), op(), task.goalRevision()).status())
        .isEqualTo("queued");
  }

  @Test
  void approvedExternalDispatchUsesFrozenPolicyBeyondLegacyCeilings() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    jdbc.update(
        "UPDATE agent_runs SET tool_calls=32,active_millis=240001 WHERE id=?", task.runId());
    assertThat(external.claim()).isPresent();
  }

  @Test
  void knownExternalReceiptSettlesReservedTimeWithoutWaitingAFullMinute() {
    long baseline =
        jdbc.queryForObject(
            "SELECT active_millis FROM agent_runs WHERE id=?", Long.class, task.runId());
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    jdbc.update(
        "UPDATE agent_external_operations SET write_started_at=clock_timestamp()-interval '2 seconds' WHERE proposal_id=?",
        proposal.id());
    var receipt =
        gateway.perform(
            external.authorize(lease, true),
            content(),
            proposal.id(),
            false,
            () -> external.authorize(lease, true));
    external.finish(lease, receipt);
    long actual =
        jdbc.queryForObject(
            "SELECT active_millis FROM agent_runs WHERE id=?", Long.class, task.runId());
    assertThat(actual).isGreaterThanOrEqualTo(baseline + 2_000).isLessThan(baseline + 10_000);
    external.finish(lease, receipt);
    assertThat(
            jdbc.queryForObject(
                "SELECT active_millis FROM agent_runs WHERE id=?", Long.class, task.runId()))
        .isEqualTo(actual);
  }

  @Test
  void rejectedBeforeDispatchReturnsUnusedTimeReservation() {
    long baseline =
        jdbc.queryForObject(
            "SELECT active_millis FROM agent_runs WHERE id=?", Long.class, task.runId());
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    external.rejectBeforeDispatch(lease, "lease_expired_before_dispatch");
    assertThat(
            jdbc.queryForObject(
                "SELECT active_millis FROM agent_runs WHERE id=?", Long.class, task.runId()))
        .isEqualTo(baseline);
  }

  @Test
  void revokedConnectionBeforeWorkerDispatchIsRejectedWithoutUnknown() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    connections.revoke(session, connection);
    var worker =
        new com.donts.backend.agent.infrastructure.execution.externalaction.ExternalActionWorker(
            external, proposals, gateway);
    org.springframework.test.util.ReflectionTestUtils.setField(worker, "running", true);
    org.springframework.test.util.ReflectionTestUtils.invokeMethod(worker, "execute", lease);
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("rejected");
    assertThat(
            conversations
                .snapshot(session.ownerId(), task.conversationId())
                .tasks()
                .getFirst()
                .status())
        .isEqualTo("blocked");
  }

  @Test
  void highRiskProposalGrantNeverWritesUntilAnIndependentImmutableApproval() {
    assertThat(proposal.status()).isEqualTo("pending");
    assertThat(external.claim()).isEmpty();
    String decision = op();
    var approved = external.approve(session, proposal.id(), decision, proposal.digest());
    assertThat(approved.status()).isEqualTo("executing");
    assertThat(external.approve(session, proposal.id(), decision, proposal.digest()))
        .isEqualTo(approved);
    String proposalId = proposal.id();
    String changedDigest = "a".repeat(64);
    assertThatThrownBy(() -> external.approve(session, proposalId, decision, changedDigest))
        .isInstanceOf(BusinessException.class);
    var lease = external.claim().orElseThrow();
    var sent = new java.util.concurrent.atomic.AtomicInteger();
    var receipt =
        gateway.perform(
            external.authorize(lease, true),
            content(),
            proposal.id(),
            false,
            () -> external.authorize(lease, true),
            sent::incrementAndGet);
    assertThat(sent.get()).isEqualTo(1);
    external.finish(lease, receipt);
    var applied = proposals.inspect(session.ownerId(), proposal.id());
    assertThat(applied.status()).isEqualTo("applied");
    assertThat(applied.receipt().operationId()).isEqualTo(proposal.id());
    assertThat(
            conversations
                .snapshot(session.ownerId(), task.conversationId())
                .tasks()
                .getFirst()
                .status())
        .isEqualTo("queued");
  }

  @Test
  void crashAfterExternalCommitOnlyLooksUpOriginalOperationAndNeverRedispatchesWrite() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    var committed =
        gateway.perform(
            external.authorize(lease, true),
            content(),
            proposal.id(),
            false,
            () -> external.authorize(lease, true));
    jdbc.update(
        "UPDATE agent_external_operations SET lease_until=clock_timestamp()-interval '1 second' WHERE proposal_id=?",
        proposal.id());
    assertThat(external.claim()).isEmpty();
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("unknown");
    external.finish(lease, committed);
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("unknown");
    String taskId = task.taskId();
    String steeringOperation = op();
    assertThatThrownBy(() -> tasks.steer(session, taskId, steeringOperation, 1, "换一个操作", List.of()))
        .isInstanceOf(BusinessException.class);
    String check = op();
    external.reconcile(session, proposal.id(), check, proposal.digest());
    external.reconcile(session, proposal.id(), check, proposal.digest());
    var lookup = external.claim().orElseThrow();
    assertThat(lookup.mode()).isEqualTo("lookup");
    var verified =
        gateway.perform(
            external.authorize(lookup, false),
            content(),
            proposal.id(),
            true,
            () -> external.authorize(lookup, false));
    assertThat(verified).isEqualTo(committed);
    external.finish(lookup, verified);
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).receipt().operationId())
        .isEqualTo(proposal.id());
    assertThat(external.claim()).isEmpty();
  }

  @Test
  void cancellationAndRevocationBeforeDispatchPreventTheRemoteWrite() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    tasks.cancel(session.ownerId(), task.taskId());
    assertThatThrownBy(() -> external.authorize(lease, true)).isInstanceOf(BusinessException.class);
    external.unknown(lease);
    assertThat(
            conversations
                .snapshot(session.ownerId(), task.conversationId())
                .tasks()
                .getFirst()
                .status())
        .isEqualTo("cancelled");
    var stranger = new SessionReference("other", session.digest());
    String proposalId = proposal.id();
    String approvalOperation = op();
    String proposalDigest = proposal.digest();
    assertThatThrownBy(
            () -> external.approve(stranger, proposalId, approvalOperation, proposalDigest))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void cancellationCommittedWhileAuthorizationWaitsForLockPreventsDispatch() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    var pending =
        whileHoldingConversation(
            () -> external.authorize(lease, true),
            () -> tasks.cancel(session.ownerId(), task.taskId()));
    assertThatThrownBy(pending::join).hasRootCauseInstanceOf(BusinessException.class);
  }

  @Test
  void receiptArrivingBehindCancellationCannotResurrectCancelledTask() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    var receipt =
        gateway.perform(
            external.authorize(lease, true),
            content(),
            proposal.id(),
            false,
            () -> external.authorize(lease, true));
    var pending =
        whileHoldingConversation(
            () -> external.finish(lease, receipt),
            () -> tasks.cancel(session.ownerId(), task.taskId()));
    pending.join();
    assertThat(
            conversations
                .snapshot(session.ownerId(), task.conversationId())
                .tasks()
                .getFirst()
                .status())
        .isEqualTo("cancelled");
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("applied");
  }

  @Test
  void leaseExpiringWhileAuthorizationWaitsForLockCannotDispatch() {
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    var pending =
        whileHoldingConversation(
            () -> external.authorize(lease, true),
            () ->
                jdbc.update(
                    "UPDATE agent_external_operations SET lease_until=clock_timestamp()-interval '1 second' WHERE proposal_id=?",
                    proposal.id()));
    assertThatThrownBy(pending::join).hasRootCauseInstanceOf(BusinessException.class);
    external.rejectBeforeDispatch(lease, "lease_expired_before_dispatch");
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("rejected");
  }

  @Test
  void explicitVerificationHasBoundedNewBudgetWithoutResettingExhaustedExecutionUsage() {
    jdbc.update("UPDATE agent_runs SET active_millis=3540000 WHERE id=?", task.runId());
    external.approve(session, proposal.id(), op(), proposal.digest());
    var lease = external.claim().orElseThrow();
    var receipt =
        gateway.perform(
            external.authorize(lease, true),
            content(),
            proposal.id(),
            false,
            () -> external.authorize(lease, true));
    external.unknown(lease);
    external.reconcile(session, proposal.id(), op(), proposal.digest());
    var lookup = external.claim();
    assertThat(lookup).isPresent();
    var verified =
        gateway.perform(
            external.authorize(lookup.orElseThrow(), false),
            content(),
            proposal.id(),
            true,
            () -> external.authorize(lookup.orElseThrow(), false));
    external.finish(lookup.orElseThrow(), verified);
    assertThat(verified).isEqualTo(receipt);
    assertThat(
            jdbc.queryForObject(
                "SELECT active_millis FROM agent_runs WHERE id=?", Long.class, task.runId()))
        .isEqualTo(3600000L);
    assertThat(
            conversations
                .snapshot(session.ownerId(), task.conversationId())
                .tasks()
                .getFirst()
                .activeMillis())
        .isGreaterThan(3600000);
    var continuation = tasks.claim().orElseThrow();
    assertThatThrownBy(
            () -> budgets.reserveModel(continuation, java.util.UUID.randomUUID().toString(), 1))
        .isInstanceOf(BusinessException.class);
    tasks.finish(continuation, null, "budget_exhausted");
    var resumed = tasks.resume(session, task.taskId(), op(), task.goalRevision());
    assertThat(resumed.authorization()).isEqualTo(2);
    assertThat(resumed.activeMillis()).isGreaterThanOrEqualTo(3660000);
  }

  private CompletableFuture<Void> whileHoldingConversation(Runnable action, Runnable mutation) {
    return new TransactionTemplate(transactions)
        .execute(
            tx -> {
              jdbc.queryForObject(
                  "SELECT id FROM agent_conversations WHERE id=? FOR UPDATE",
                  String.class,
                  task.conversationId());
              CompletableFuture<Void> future = CompletableFuture.runAsync(action);
              inFlight.add(future);
              // 同线程轮询保留持锁事务；只有真实等待会话锁后才提交取消或租约变更。
              await("并发操作等待真实 PostgreSQL 会话锁")
                  .pollInSameThread()
                  .atMost(Duration.ofSeconds(10))
                  .pollInterval(Duration.ofMillis(10))
                  .untilAsserted(
                      () -> {
                        jdbc.execute("SELECT pg_stat_clear_snapshot()");
                        Integer waiting =
                            jdbc.queryForObject(
                                "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%agent_conversations%'",
                                Integer.class);
                        assertThat(waiting).isNotNull().isPositive();
                      });
              mutation.run();
              return future;
            });
  }

  McpActionContent content() {
    return com.donts.backend.common.json.JsonUtils.fromJson(
        proposals.body(session.ownerId(), proposal.id()), McpActionContent.class);
  }
}
