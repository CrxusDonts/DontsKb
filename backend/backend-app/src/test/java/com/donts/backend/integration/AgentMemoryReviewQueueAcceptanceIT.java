package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.infrastructure.execution.memory.MemoryReviewTiming;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewClaim;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewQueue;
import com.donts.backend.identity.api.IdentityApi;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentMemoryReviewQueueAcceptanceIT {
  @Autowired MemoryReviewQueue queue;
  @Autowired JdbcTemplate jdbc;
  @Autowired IdentityApi identity;
  @Autowired Environment environment;
  @Autowired TransactionTemplate transactions;

  private String owner;
  private String conversation;
  private static final String TEXT = "今后把检查结果写在开头。";
  private static final String MODEL = "queue-review-test";

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    AgentEpisodeMemoryAcceptanceIT.isolated(registry);
  }

  @BeforeEach
  void setup() {
    owner = identity.initialize("q-" + id().substring(0, 12), "isolated-review-password-2026").id();
    conversation = id();
    jdbc.update(
        "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES (?,?,?,'回顾测试')",
        conversation,
        owner,
        id());
    jdbc.update(
        """
        INSERT INTO model_connections(id,provider,endpoint,credential_ref)
        VALUES (?,'openai-compatible','https://example.invalid/v1','server-primary') ON CONFLICT DO NOTHING
        """,
        MODEL);
    jdbc.update(
        """
        INSERT INTO configured_models(id,connection_id,model_name,config_version)
        VALUES (?,?,'queue','test') ON CONFLICT DO NOTHING
        """,
        MODEL,
        MODEL);
  }

  @Test
  void recoveredClaimCannotCommitStaleResultAndMessageWritesRollBackWithFinish() {
    String first = newTask();
    queue.enqueue(owner, first);
    queue.enqueue(owner, first);
    prioritize(first);
    MemoryReviewClaim abandoned = queue.claim(0);
    assertThat(abandoned.messageId()).isEqualTo(first);
    var original = queue.source(abandoned);
    assertThat(original.content()).isEqualTo(TEXT);
    jdbc.update(
        "UPDATE agent_memory_reviews SET lease_until=clock_timestamp()-interval '1 second' WHERE"
            + " message_id=?",
        first);
    MemoryReviewClaim reclaimed = queue.claim(0);
    assertThat(reclaimed.messageId()).isEqualTo(first);
    assertThat(reclaimed.claimToken()).isNotEqualTo(abandoned.claimToken());
    AtomicBoolean stale = new AtomicBoolean();
    queue.complete(abandoned, original, () -> stale.set(true));
    assertThat(stale).isFalse();
    assertThatThrownBy(
            () ->
                queue.complete(
                    reclaimed,
                    original,
                    () -> {
                      jdbc.update(
                          "UPDATE agent_conversations SET title='uncommitted' WHERE id=?",
                          conversation);
                      throw new IllegalStateException("simulate interrupted transaction");
                    }))
        .isInstanceOf(IllegalStateException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT title FROM agent_conversations WHERE id=?", String.class, conversation))
        .isEqualTo("回顾测试");
    assertThat(queue.source(reclaimed)).isEqualTo(original);
    jdbc.update(
        "INSERT INTO agent_memory_settings(owner_id,evidence_after,evidence_message_id) VALUES"
            + " (?,clock_timestamp(),?)",
        owner,
        first);
    assertThat(queue.source(reclaimed)).isEqualTo(original);
    jdbc.update(
        "UPDATE agent_memory_settings SET evidence_message_id=NULL WHERE owner_id=?", owner);
    queue.complete(reclaimed, original, () -> stale.set(true));
    assertThat(stale).isFalse();
    assertThat(completed(first)).isTrue();
  }

  @Test
  void attemptsStopAfterCrashAtLastLeaseAndExpiredSourcesAreRemoved() {
    String message = newTask();
    queue.enqueue(owner, message);
    prioritize(message);
    MemoryReviewClaim first = queue.claim(0);
    assertThat(first.messageId()).isEqualTo(message);
    queue.defer(first, "model_failed");
    assertThat(
            jdbc.queryForObject(
                "SELECT available_at>clock_timestamp() AND claim_token IS NULL FROM"
                    + " agent_memory_reviews WHERE message_id=?",
                Boolean.class,
                message))
        .isTrue();
    prioritize(message);
    queue.defer(queue.claim(0), "timeout");
    prioritize(message);
    assertThat(queue.claim(0).messageId()).isEqualTo(message);
    jdbc.update(
        "UPDATE agent_memory_reviews SET lease_until=clock_timestamp()-interval '1 second' WHERE"
            + " message_id=?",
        message);
    queue.prune();
    assertThat(completed(message)).isTrue();
    jdbc.update(
        "UPDATE agent_memory_reviews SET source_created_at=clock_timestamp()-interval '91 days'"
            + " WHERE message_id=?",
        message);
    queue.prune();
    assertThat(count(message)).isZero();
  }

  @Test
  void historicalReviewAndLiveAdmissionUseTheSameAuthoritativeSources() {
    String first = newTask();
    String task =
        jdbc.queryForObject(
            "SELECT linked_task_id FROM agent_conversation_messages WHERE id=?",
            String.class,
            first);
    String directed = steer(task, true);
    String synthetic = steer(task, false);
    String branched = newTask();
    jdbc.update(
        "UPDATE agent_tasks SET parent_task_id=? WHERE trigger_message_id=?", task, branched);
    String scheduled = newTask();
    String scheduleId = id();
    jdbc.update(
        """
        INSERT INTO agent_schedules(id,owner_id,conversation_id,created_by_task_id,session_digest,
          instruction,type,run_at,time_zone,status,next_run_at)
        VALUES (?,?,?,?,'digest','一次提醒','once',now(),'UTC','completed',NULL)
        """,
        scheduleId,
        owner,
        conversation,
        task);
    jdbc.update(
        """
        INSERT INTO agent_schedule_occurrences(task_id,schedule_id,scheduled_for)
        SELECT id,?,now() FROM agent_tasks WHERE trigger_message_id=?
        """,
        scheduleId,
        scheduled);
    transactions.executeWithoutResult(
        probe -> {
          jdbc.update(
              "UPDATE agent_memory_review_backfill SET"
                  + " after_owner=?,cutoff=clock_timestamp(),completed=false",
              owner.substring(0, owner.length() - 1));
          queue.backfill();
          assertThat(count(first)).isOne();
          assertThat(count(directed)).isOne();
          assertThat(count(synthetic)).isZero();
          assertThat(count(branched)).isZero();
          assertThat(count(scheduled)).isZero();
          probe.setRollbackOnly();
        });
    for (String message : new String[] {first, directed, synthetic, branched, scheduled}) {
      queue.enqueue(owner, message);
    }
    assertThat(count(first)).isOne();
    assertThat(count(directed)).isOne();
    assertThat(count(synthetic)).isZero();
    assertThat(count(branched)).isZero();
    assertThat(count(scheduled)).isZero();
    prioritize(first);
    assertUnclaimedByAnotherPoll(300_000);
    MemoryReviewClaim initial =
        transactions.execute(
            status -> {
              MemoryReviewClaim picked = queue.claim(0);
              assertThat(picked.messageId()).isEqualTo(first);
              // 同账号还有第二条消息，另一连接也必须跳过正在认领的账号。
              CompletableFuture.runAsync(
                      () -> assertUnclaimedByAnotherPoll(0),
                      command -> Thread.ofVirtual().start(command))
                  .orTimeout(3, TimeUnit.SECONDS)
                  .join();
              return picked;
            });
    prioritize(directed);
    assertUnclaimedByAnotherPoll(0);
    queue.complete(initial, queue.source(initial), () -> {});
    MemoryReviewClaim next = queue.claim(0);
    assertThat(next.messageId()).isEqualTo(directed);
    queue.complete(next, queue.source(next), () -> {});
  }

  @Test
  void unboundQueuedAndSteeredSourcesWaitWithoutUsingRetriesOrBlockingReadySources() {
    long quiet =
        Binder.get(environment)
            .bindOrCreate("backend.agent.memory-review", MemoryReviewTiming.class)
            .quietPeriod()
            .toMillis();
    assertThat(quiet).isEqualTo(30_000);
    String queued = newTask();
    String task =
        jdbc.queryForObject(
            "SELECT linked_task_id FROM agent_conversation_messages WHERE id=?",
            String.class,
            queued);
    jdbc.update("UPDATE agent_tasks SET status='queued' WHERE id=?", task);
    String newer = newTask();
    queue.enqueue(owner, queued);
    queue.enqueue(owner, newer);
    prioritize(queued);
    prioritize(newer);
    // 模拟真实默认 30 秒静默窗口已过去，两段原话已可按绑定状态分开处理。
    jdbc.update(
        "UPDATE agent_memory_reviews SET source_created_at=source_created_at-interval '45 seconds'"
            + " WHERE owner_id=?",
        owner);
    MemoryReviewClaim ready = queue.claim(quiet);
    assertThat(ready.messageId()).isEqualTo(newer);
    queue.complete(ready, queue.source(ready), () -> {});
    assertThat(
            jdbc.queryForObject(
                "SELECT attempts FROM agent_memory_reviews WHERE message_id=?",
                Integer.class,
                queued))
        .isZero();

    String run = id(), modelRequest = id();
    jdbc.update("UPDATE agent_tasks SET status='running' WHERE id=?", task);
    jdbc.update(
        "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until) VALUES"
            + " (?,?,1,'running',now()+interval '1 minute')",
        run,
        task);
    jdbc.update(
        """
        INSERT INTO agent_model_request_bindings(request_id,owner_id,task_id,run_id,selection_revision,binding)
        VALUES (?,?,?,?,1,'{}'::jsonb)
        """,
        modelRequest,
        owner,
        task,
        run);
    jdbc.update(
        """
        INSERT INTO agent_model_reservations(operation_id,owner_id,task_id,run_id,budget_epoch,reserved_output,charged_output)
        VALUES (?,?,?,?,1,10,0)
        """,
        modelRequest,
        owner,
        task,
        run);
    MemoryReviewClaim bound = queue.claim(quiet);
    assertThat(bound.messageId()).isEqualTo(queued);
    queue.complete(bound, queue.source(bound), () -> {});

    // 后续 steer 不沿用用户发出这句原话之前的模型请求。
    String steer = steer(task, true);
    queue.enqueue(owner, steer);
    prioritize(steer);
    assertUnclaimedByAnotherPoll(0);
    assertThat(
            jdbc.queryForObject(
                "SELECT attempts FROM agent_memory_reviews WHERE message_id=?",
                Integer.class,
                steer))
        .isZero();
    // 前台结束后仍能领取无绑定的原话，由处理器记录模型不可用。收尾只影响本用例的任务。
    jdbc.update("UPDATE agent_runs SET status='completed' WHERE id=?", run);
    jdbc.update("UPDATE agent_tasks SET status='completed' WHERE id=?", task);
    MemoryReviewClaim terminal = queue.claim(0);
    assertThat(terminal.messageId()).isEqualTo(steer);
    queue.complete(terminal, queue.source(terminal), () -> {});
  }

  private void assertUnclaimedByAnotherPoll(long quietMillis) {
    transactions.executeWithoutResult(
        probe -> {
          MemoryReviewClaim other = queue.claim(quietMillis);
          if (other != null) {
            assertThat(other.ownerId()).isNotEqualTo(owner);
          }
          probe.setRollbackOnly();
        });
  }

  private String newTask() {
    String message = id(), task = id(), op = id();
    jdbc.update(
        """
        INSERT INTO agent_conversation_messages(id,conversation_id,owner_id,operation_id,role,kind,content,
            action,request_fingerprint)
        VALUES (?,?,?,?,'user','user_input',?,'new_task',repeat('a',64))
        """,
        message,
        conversation,
        owner,
        op,
        TEXT);
    jdbc.update(
        """
        INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,
            model_id,model_version,status,trigger_message_id)
        VALUES (?,?,?,?,'review',?,?,?,'test','completed',?)
        """,
        task,
        conversation,
        owner,
        op,
        TEXT,
        TEXT,
        MODEL,
        message);
    jdbc.update(
        "UPDATE agent_conversation_messages SET linked_task_id=? WHERE id=?", task, message);
    return message;
  }

  private String steer(String task, boolean human) {
    String message = id(), op = id();
    jdbc.update(
        """
        INSERT INTO agent_task_actions(task_id,operation_id,kind,base_revision,instruction) VALUES (?,?,'steer',1,?)
        """,
        task,
        op,
        TEXT);
    jdbc.update(
        """
        INSERT INTO agent_conversation_messages(id,conversation_id,owner_id,operation_id,role,kind,content,
          action,request_fingerprint,linked_task_id,target_task_id,target_goal_revision)
        VALUES (?,?,?,?,'user','user_input',?,'steer',?,?,?,1)
        """,
        message,
        conversation,
        owner,
        op,
        TEXT,
        human ? "b".repeat(64) : null,
        task,
        task);
    return message;
  }

  private void prioritize(String message) {
    jdbc.update(
        "UPDATE agent_memory_reviews SET available_at='2000-01-01' WHERE message_id=?", message);
  }

  private boolean completed(String message) {
    return Boolean.TRUE.equals(
        jdbc.queryForObject(
            "SELECT finished_at IS NOT NULL FROM agent_memory_reviews WHERE message_id=?",
            Boolean.class,
            message));
  }

  private int count(String message) {
    return jdbc.queryForObject(
        "SELECT count(*) FROM agent_memory_reviews WHERE message_id=?", Integer.class, message);
  }

  private static String id() {
    return UUID.randomUUID().toString();
  }
}
