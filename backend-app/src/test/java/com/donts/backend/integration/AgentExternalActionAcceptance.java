package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.*;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.*;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentExternalActionAcceptance {
  @Autowired TaskStore tasks;
  @Autowired McpConnectionStore connections;
  @Autowired ExternalActionStore external;
  @Autowired ApprovalStore proposals;
  @Autowired IdentityApi identity;
  @Autowired McpGateway gateway;
  @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
  @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
  final java.util.List<java.util.concurrent.CompletableFuture<Void>> inFlight =
      new java.util.ArrayList<>();
  SessionReference session;
  ExecutionLease task;
  ProposalSummary proposal;
  String connection;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry r) {
    AgentPersistenceAcceptance.environment(r);
  }

  String op() {
    return UUID.randomUUID().toString();
  }

  @BeforeEach
  void setup() throws Exception {
    String owner =
        identity.initialize("act-" + op().substring(0, 12), "isolated-contract-password-2026").id();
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
    String conversation = tasks.createConversation(owner, op()).id();
    tasks.enqueue(
        session,
        conversation,
        op(),
        "外部正式操作",
        AgentPersistenceAcceptance.MODEL,
        "action",
        List.of());
    task = tasks.claim().orElseThrow();
    var content =
        gateway.actionContent(
            connections.resolveAction(task, connection, "publish_note"),
            "publish_note",
            Map.of("resourceId", "test-note", "baseRevision", 2, "text", "只供本次隔离测试"));
    proposal = external.prepare(task, "native-action", content);
    tasks.finish(task, null, "approval_required");
  }

  @AfterEach
  void release() {
    for (var future : inFlight)
      try {
        future.get(10, java.util.concurrent.TimeUnit.SECONDS);
      } catch (Exception ignored) {
      }
    if (session != null) {
      jdbc.update(
          "UPDATE agent_runs SET status='blocked' WHERE task_id IN (SELECT id FROM agent_tasks WHERE owner_id=?) AND status='running'",
          session.ownerId());
      jdbc.update(
          "UPDATE agent_tasks SET status='cancelled' WHERE owner_id=? AND status IN ('queued','running','waiting_confirmation','stopping')",
          session.ownerId());
    }
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(
      strings = {"tool_calls=32", "active_millis=240001"})
  void exhaustedApprovedWriteIsRejectedWithoutVerificationAndCanBeResumed(String exhaustion) {
    external.approve(session, proposal.id(), op(), proposal.digest());
    jdbc.update("UPDATE agent_runs SET " + exhaustion + " WHERE id=?", task.runId());
    assertThat(external.claim()).isEmpty();
    assertThat(proposals.inspect(session.ownerId(), proposal.id()).status()).isEqualTo("rejected");
    assertThat(
            jdbc.queryForObject(
                "SELECT receipt->>'reason' FROM agent_external_operations WHERE proposal_id=?",
                String.class,
                proposal.id()))
        .isEqualTo("budget_exhausted_before_dispatch");
    var blocked = tasks.snapshot(session.ownerId(), task.conversationId()).tasks().getFirst();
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
    assertThat(proposals.reject(session, proposal.id(), op(), proposal.digest()).status())
        .isEqualTo("rejected");
    assertThat(tasks.resume(session, task.taskId(), op(), task.goalRevision()).status())
        .isEqualTo("queued");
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
    assertThat(tasks.snapshot(session.ownerId(), task.conversationId()).tasks().getFirst().status())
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
    assertThatThrownBy(() -> external.approve(session, proposal.id(), decision, "a".repeat(64)))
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
    assertThat(tasks.snapshot(session.ownerId(), task.conversationId()).tasks().getFirst().status())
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
    assertThatThrownBy(() -> tasks.steer(session, task.taskId(), op(), 1, "换一个操作"))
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
    assertThat(tasks.snapshot(session.ownerId(), task.conversationId()).tasks().getFirst().status())
        .isEqualTo("cancelled");
    var stranger = new SessionReference("other", session.digest());
    assertThatThrownBy(() -> external.approve(stranger, proposal.id(), op(), proposal.digest()))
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
    assertThat(tasks.snapshot(session.ownerId(), task.conversationId()).tasks().getFirst().status())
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
    jdbc.update("UPDATE agent_runs SET active_millis=240000 WHERE id=?", task.runId());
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
        .isEqualTo(300000L);
    assertThat(
            tasks
                .snapshot(session.ownerId(), task.conversationId())
                .tasks()
                .getFirst()
                .activeMillis())
        .isGreaterThan(300000);
    var continuation = tasks.claim().orElseThrow();
    assertThatThrownBy(() -> tasks.reserveModel(continuation))
        .isInstanceOf(BusinessException.class);
    tasks.finish(continuation, null, "budget_exhausted");
    var resumed = tasks.resume(session, task.taskId(), op(), task.goalRevision());
    assertThat(resumed.authorization()).isEqualTo(2);
    assertThat(resumed.activeMillis()).isGreaterThanOrEqualTo(360000);
  }

  private java.util.concurrent.CompletableFuture<Void> whileHoldingConversation(
      Runnable action, Runnable mutation) {
    return new org.springframework.transaction.support.TransactionTemplate(transactions)
        .execute(
            tx -> {
              jdbc.queryForObject(
                  "SELECT id FROM agent_conversations WHERE id=? FOR UPDATE",
                  String.class,
                  task.conversationId());
              var future = java.util.concurrent.CompletableFuture.runAsync(action);
              inFlight.add(future);
              long deadline = System.nanoTime() + java.time.Duration.ofSeconds(10).toNanos();
              while (System.nanoTime() < deadline) {
                jdbc.execute("SELECT pg_stat_clear_snapshot()");
                Integer waiting =
                    jdbc.queryForObject(
                        "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%agent_conversations%'",
                        Integer.class);
                if (waiting != null && waiting > 0) {
                  mutation.run();
                  return future;
                }
                try {
                  Thread.sleep(10);
                } catch (InterruptedException e) {
                  Thread.currentThread().interrupt();
                  throw new IllegalStateException(e);
                }
              }
              throw new AssertionError(
                  "Concurrent operation did not reach the actual PostgreSQL conversation lock");
            });
  }

  McpActionContent content() {
    return com.donts.backend.common.json.JsonUtils.fromJson(
        proposals.body(session.ownerId(), proposal.id()), McpActionContent.class);
  }
}
