package com.donts.backend.capture.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.donts.backend.capture.application.enrichment.port.CaptureEnrichmentWorkerPort;
import com.donts.backend.capture.application.snapshot.port.CaptureSnapshotWorkerPort;
import com.donts.backend.capture.infrastructure.persistence.CaptureMapper;
import com.donts.backend.capture.infrastructure.persistence.CaptureRow;
import com.donts.backend.capture.infrastructure.persistence.enrichment.CaptureEnrichmentMapper;
import com.donts.backend.capture.infrastructure.persistence.enrichment.CaptureEnrichmentRow;
import com.donts.backend.capture.infrastructure.persistence.snapshot.CaptureSnapshotMapper;
import com.donts.backend.capture.infrastructure.persistence.snapshot.CaptureSnapshotRow;
import com.donts.backend.capture.infrastructure.search.CaptureSearchMapper;
import com.donts.backend.capture.infrastructure.worker.CaptureEnrichmentRunner;
import com.donts.backend.capture.infrastructure.worker.CaptureSnapshotRunner;
import com.donts.backend.capture.infrastructure.worker.InMemoryCaptureWorkerSignal;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

class CaptureWorkerAndMapperSqlTest {
  private static final Instant NOW = Instant.parse("2026-11-21T12:00:00Z");

  @Test
  void workerRunnersWakeOnSignalRecoverFromRuntimeErrorAndStopCleanly() {
    InMemoryCaptureWorkerSignal signal = new InMemoryCaptureWorkerSignal();
    AtomicInteger snapshotAttempts = new AtomicInteger();
    CaptureSnapshotWorkerPort snapshotWorker =
        () -> {
          int count = snapshotAttempts.incrementAndGet();
          if (count == 1) {
            throw new IllegalStateException("transient");
          }
          return false;
        };

    AtomicInteger enrichmentCalls = new AtomicInteger();
    CaptureEnrichmentWorkerPort enrichmentWorker = () -> enrichmentCalls.incrementAndGet() == 1;

    CaptureSnapshotRunner snapshotRunner = new CaptureSnapshotRunner(snapshotWorker, signal);
    CaptureEnrichmentRunner enrichmentRunner =
        new CaptureEnrichmentRunner(enrichmentWorker, signal);

    snapshotRunner.start();
    enrichmentRunner.start();
    try {
      signal.signalSnapshot();
      signal.signalEnrichment();
      await()
          .atMost(Duration.ofSeconds(5))
          .untilAsserted(
              () -> {
                assertThat(snapshotAttempts.get()).isGreaterThanOrEqualTo(2);
                assertThat(enrichmentCalls.get()).isGreaterThanOrEqualTo(2);
              });
    } finally {
      snapshotRunner.stop();
      enrichmentRunner.stop();
    }
    assertThat(snapshotRunner.isRunning()).isFalse();
    assertThat(enrichmentRunner.isRunning()).isFalse();
  }

  @Test
  void bindsAllDynamicMyBatisMapperSqlWithoutSyntaxOrOgnlErrors() {
    Configuration cfg = new Configuration();
    cfg.setMapUnderscoreToCamelCase(true);
    cfg.addMapper(CaptureMapper.class);
    cfg.addMapper(CaptureSnapshotMapper.class);
    cfg.addMapper(CaptureEnrichmentMapper.class);
    cfg.addMapper(CaptureSearchMapper.class);

    // 1. CaptureMapper listOwned across all 5 views + filters + cursor
    for (String view : List.of("all", "pinned", "archived", "trashed", "random")) {
      Map<String, Object> params = new HashMap<>();
      params.put("ownerId", "owner-1");
      params.put("view", view);
      params.put("kind", "link");
      params.put("tag", "java");
      params.put("searchPattern", "%hello%");
      params.put("hasCursor", !"random".equals(view));
      params.put("cursorPinned", true);
      params.put("cursorCreatedAt", NOW);
      params.put("cursorTrashedAt", NOW);
      params.put("cursorId", "00000000-0000-4000-8000-000000000001");
      params.put("limit", 25);

      String sql =
          cfg.getMappedStatement(CaptureMapper.class.getName() + ".listOwned")
              .getBoundSql(params)
              .getSql();
      assertThat(sql)
          .contains("public.captures")
          .contains("LIMIT ?")
          .contains("cs.title IS NOT NULL")
          .contains("cs.description IS NOT NULL")
          .contains("cs.readable_markdown IS NOT NULL")
          .contains("ce.status = 'ready'")
          .contains("ce.summary IS NOT NULL")
          .contains("ce.image_caption IS NOT NULL");
      if ("trashed".equals(view)) {
        assertThat(sql).contains("c.trashed_at DESC");
      } else if ("random".equals(view)) {
        assertThat(sql).contains("ORDER BY random()");
      } else {
        assertThat(sql).contains("c.pinned DESC");
      }
    }

    // Batch queries on CaptureMapper
    Map<String, Object> batchParams =
        Map.of("ownerId", "owner-1", "captureIds", List.of("c1", "c2"));
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".listAssetsByCaptureIds")
                .getBoundSql(batchParams)
                .getSql())
        .contains("public.capture_assets");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".listTagsByCaptureIds")
                .getBoundSql(batchParams)
                .getSql())
        .contains("public.capture_tag_links");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".listEntrySummaries")
                .getBoundSql(batchParams)
                .getSql())
        .contains(
            "public.capture_entries",
            "GROUP BY capture_id",
            "ORDER BY created_at DESC, id DESC",
            "LIMIT 1");

    CaptureRow row = new CaptureRow();
    row.setId("c1");
    row.setOwnerId("owner-1");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".updateCapture")
                .getBoundSql(Map.of("row", row, "baseRevision", 1L))
                .getSql())
        .contains("revision = ?");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".stats")
                .getBoundSql("owner-1")
                .getSql())
        .contains("FILTER");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".listTagCounts")
                .getBoundSql(Map.of("ownerId", "owner-1", "limit", 200))
                .getSql())
        .contains("GROUP BY t.id, t.name");

    Map<String, Object> cascadeParams = Map.of("ownerId", "owner-1", "captureId", "c1");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".lockTrashedCaptureId")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("public.captures", "trashed_at IS NOT NULL", "FOR UPDATE");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".deleteAssetsByCapture")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("DELETE FROM public.capture_assets");
    assertThat(
            cfg.getMappedStatement(
                    CaptureMapper.class.getName() + ".deleteCreationReceiptsByCapture")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("DELETE FROM public.capture_creation_receipts");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".deleteEnrichmentsByCapture")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("DELETE FROM public.capture_enrichments");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".deleteEntriesByCapture")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("DELETE FROM public.capture_entries");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".deleteSnapshotsByCapture")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("DELETE FROM public.capture_snapshots");
    assertThat(
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".deleteTagLinksByCapture")
                .getBoundSql(cascadeParams)
                .getSql())
        .contains("DELETE FROM public.capture_tag_links");

    // 2. CaptureSnapshotMapper claim / complete / scheduleRefresh / listOwned
    String claimSnapshotSql =
        cfg.getMappedStatement(CaptureSnapshotMapper.class.getName() + ".claim")
            .getBoundSql(Map.of("leaseOwner", "w1", "now", NOW, "leaseExpiresAt", NOW))
            .getSql();
    assertThat(claimSnapshotSql).contains("FOR UPDATE OF s SKIP LOCKED").contains("s.attempts + 1");

    CaptureSnapshotRow snapRow = new CaptureSnapshotRow();
    snapRow.setCaptureId("c1");
    snapRow.setOwnerId("owner-1");
    assertThat(
            cfg.getMappedStatement(CaptureSnapshotMapper.class.getName() + ".complete")
                .getBoundSql(Map.of("row", snapRow, "leaseOwner", "w1"))
                .getSql())
        .contains("lease_owner = ?");

    // 3. CaptureEnrichmentMapper claim / complete / scheduleReEnrich
    String claimEnrichSql =
        cfg.getMappedStatement(CaptureEnrichmentMapper.class.getName() + ".claim")
            .getBoundSql(Map.of("leaseOwner", "w1", "now", NOW, "leaseExpiresAt", NOW))
            .getSql();
    assertThat(claimEnrichSql)
        .contains("FOR UPDATE OF e SKIP LOCKED")
        .contains("s.status = 'pending'");

    CaptureEnrichmentRow enrichRow = new CaptureEnrichmentRow();
    enrichRow.setCaptureId("c1");
    enrichRow.setOwnerId("owner-1");
    assertThat(
            cfg.getMappedStatement(CaptureEnrichmentMapper.class.getName() + ".complete")
                .getBoundSql(Map.of("row", enrichRow, "leaseOwner", "w1"))
                .getSql())
        .contains("lease_owner = ?");

    assertThat(
            cfg.getMappedStatement(CaptureSnapshotMapper.class.getName() + ".releaseLease")
                .getBoundSql(
                    Map.of("captureId", "c1", "ownerId", "owner-1", "leaseOwner", "w1", "now", NOW))
                .getSql())
        .contains("GREATEST(attempts - 1, 0)");

    assertThat(
            cfg.getMappedStatement(CaptureEnrichmentMapper.class.getName() + ".releaseLease")
                .getBoundSql(
                    Map.of("captureId", "c1", "ownerId", "owner-1", "leaseOwner", "w1", "now", NOW))
                .getSql())
        .contains("GREATEST(attempts - 1, 0)");

    // 4. CaptureSearchMapper search pushes EXISTS + IS NOT NULL into candidates before paged
    // snippet reads
    Map<String, Object> searchParams = new HashMap<>();
    searchParams.put("ownerId", "owner-1");
    searchParams.put("pattern", "%hello%");
    searchParams.put("updatedAfter", NOW);
    searchParams.put("afterScore", 2);
    searchParams.put("afterUpdatedAt", NOW);
    searchParams.put("afterId", "c0");
    searchParams.put("afterType", "capture");
    searchParams.put("limit", 20);
    String searchSql =
        cfg.getMappedStatement(CaptureSearchMapper.class.getName() + ".search")
            .getBoundSql(searchParams)
            .getSql();
    assertThat(searchSql)
        .contains("cs.title IS NOT NULL")
        .contains("cs.description IS NOT NULL")
        .contains("cs.readable_markdown IS NOT NULL")
        .contains("ce.status = 'ready'")
        .contains("ce.summary IS NOT NULL")
        .contains("ce.image_caption IS NOT NULL")
        .contains("paged AS (")
        .contains("FROM paged p");
  }

  @Test
  void workerRunnersExecuteConcurrentlyWithinBoundedSemaphoreOfFour() throws Exception {
    InMemoryCaptureWorkerSignal signal = new InMemoryCaptureWorkerSignal();
    AtomicInteger remainingJobs = new AtomicInteger(6);
    AtomicInteger active = new AtomicInteger();
    AtomicInteger maxActive = new AtomicInteger();
    java.util.concurrent.CountDownLatch fourReached = new java.util.concurrent.CountDownLatch(4);
    java.util.concurrent.CountDownLatch releaseBarrier = new java.util.concurrent.CountDownLatch(1);

    CaptureEnrichmentWorkerPort concurrentWorker =
        new CaptureEnrichmentWorkerPort() {
          @Override
          public boolean runOne() {
            return runOne(null);
          }

          @Override
          public boolean runOne(Runnable onClaimed) {
            if (remainingJobs.getAndUpdate(n -> n > 0 ? n - 1 : 0) == 0) {
              return false;
            }
            if (onClaimed != null) {
              onClaimed.run();
            }
            int nowActive = active.incrementAndGet();
            maxActive.accumulateAndGet(nowActive, Math::max);
            fourReached.countDown();
            try {
              releaseBarrier.await(3, java.util.concurrent.TimeUnit.SECONDS);
            } catch (InterruptedException interrupted) {
              Thread.currentThread().interrupt();
            } finally {
              active.decrementAndGet();
            }
            return true;
          }
        };

    CaptureEnrichmentRunner runner = new CaptureEnrichmentRunner(concurrentWorker, signal);
    runner.start();
    try {
      signal.signalEnrichment();
      assertThat(fourReached.await(3, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      // Give brief window to verify concurrency stays bounded at 4 even with 6 jobs queued.
      Thread.sleep(50L);
      assertThat(maxActive.get()).isEqualTo(4);
      releaseBarrier.countDown();
      await()
          .atMost(Duration.ofSeconds(3))
          .untilAsserted(() -> assertThat(remainingJobs.get()).isZero());
    } finally {
      releaseBarrier.countDown();
      runner.stop();
    }
  }
}
