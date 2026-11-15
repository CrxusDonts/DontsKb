package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.DeltaPart;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.stream.StreamDeltaBuffer;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Deterministic stream load, runnable only with the disposable acceptance database. */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentStreamPerformanceIT {
  @Autowired TaskStore tasks;
  @Autowired IdentityApi identity;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptanceIT.environment(registry);
  }

  @Test
  void concurrentDeterministicFragments() throws Exception {
    String owner =
        identity
            .initialize(
                "perf-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-contract-password-2026")
            .id();
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    ModelView model =
        new ModelView("contract-model", "deterministic-only", "contract-v1", true, "responses");
    String[] conversations = new String[2];
    for (int i = 0; i < 2; i++) {
      conversations[i] = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
      tasks.enqueue(session, conversations[i], UUID.randomUUID().toString(), "performance");
    }
    ExecutionLease first = tasks.claim().orElseThrow();
    ExecutionLease second = tasks.claim().orElseThrow();
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    String mode = System.getenv().getOrDefault("AGENT_PERFORMANCE_MODE", "legacy");
    assertThat(mode).isIn("legacy", "batched");
    CompletableFuture<Emission> a =
        CompletableFuture.supplyAsync(() -> emit(first, ready, start, mode));
    CompletableFuture<Emission> b =
        CompletableFuture.supplyAsync(() -> emit(second, ready, start, mode));
    assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
    String walStart = jdbc.queryForObject("SELECT pg_current_wal_insert_lsn()::text", String.class);
    jdbc.execute("SELECT 'STREAM_PERF_START'");
    long begin = System.nanoTime();
    start.countDown();
    Emission firstA = a.get(90, TimeUnit.SECONDS);
    Emission firstB = b.get(90, TimeUnit.SECONDS);
    long duration = System.nanoTime() - begin;
    long cancelStart = System.nanoTime();
    tasks.cancel(owner, first.taskId());
    long cancel = System.nanoTime() - cancelStart;
    jdbc.execute("SELECT 'STREAM_PERF_END'");
    String walEnd = jdbc.queryForObject("SELECT pg_current_wal_insert_lsn()::text", String.class);
    java.math.BigDecimal walBytes =
        jdbc.queryForObject(
            "SELECT pg_wal_lsn_diff(CAST(? AS pg_lsn), CAST(? AS pg_lsn))",
            java.math.BigDecimal.class,
            walEnd,
            walStart);
    assertThat(walBytes).isNotNull();
    assertThat(walBytes.longValueExact()).isGreaterThanOrEqualTo(0);
    int batches =
        jdbc.queryForObject(
            "SELECT count(*) FROM agent_stream_batches WHERE owner_id=?", Integer.class, owner);
    if ("batched".equals(mode)) {
      assertThat(batches).isPositive().isLessThan(4000);
      assertThat((long) batches).isEqualTo(firstA.batches() + firstB.batches());
    } else {
      assertThat(batches).isZero();
    }
    for (ExecutionLease lease : List.of(first, second)) {
      assertThat(
              jdbc.queryForObject(
                  "SELECT content FROM agent_stream_messages WHERE owner_id=? AND task_id=? AND goal_revision=?",
                  String.class,
                  owner,
                  lease.taskId(),
                  lease.goalRevision()))
          .isEqualTo("0123456789abcdef".repeat(2000));
    }
    String result =
        "{\"mode\":\"%s\",\"first_commit_ms\":[%.3f,%.3f],\"load_duration_ms\":%.3f,\"cancel_ms\":%.3f,\"committed_fragments\":4000,\"committed_batches\":%d,\"wal_start_lsn\":\"%s\",\"wal_end_lsn\":\"%s\",\"wal_bytes\":%d}"
            .formatted(
                mode,
                firstA.firstCommitNanos() / 1_000_000.0,
                firstB.firstCommitNanos() / 1_000_000.0,
                duration / 1_000_000.0,
                cancel / 1_000_000.0,
                batches,
                walStart,
                walEnd,
                walBytes.longValueExact());
    Files.writeString(Path.of(System.getenv("AGENT_PERFORMANCE_OUTPUT")), result);
  }

  private Emission emit(
      ExecutionLease lease, CountDownLatch ready, CountDownLatch start, String mode) {
    try {
      ready.countDown();
      start.await();
      long begin = System.nanoTime();
      AtomicLong first = new AtomicLong();
      AtomicLong batches = new AtomicLong();
      try (StreamDeltaBuffer buffer =
          new StreamDeltaBuffer(
              (kind, text) -> {
                StreamDeltaBatch batch =
                    new StreamDeltaBatch(
                        UUID.randomUUID().toString(),
                        batches.incrementAndGet(),
                        List.of(new DeltaPart(kind, text)));
                tasks.appendDeltas(lease, batch);
                first.compareAndSet(0, System.nanoTime() - begin);
              })) {
        for (int i = 0; i < 2000; i++) {
          long deadline = begin + i * 5_000_000L;
          long remaining = deadline - System.nanoTime();
          if (remaining > 0) TimeUnit.NANOSECONDS.sleep(remaining);
          if ("batched".equals(mode)) {
            buffer.append("text", "0123456789abcdef");
          } else {
            tasks.delta(lease, "0123456789abcdef");
            first.compareAndSet(0, System.nanoTime() - begin);
          }
        }
      }
      return new Emission(first.get(), batches.get());
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(error);
    }
  }

  private record Emission(long firstCommitNanos, long batches) {}
}
