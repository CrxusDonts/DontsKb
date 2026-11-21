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
      assertThat(sql).contains("public.captures").contains("LIMIT ?");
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
            cfg.getMappedStatement(CaptureMapper.class.getName() + ".listEntriesByCaptureIds")
                .getBoundSql(batchParams)
                .getSql())
        .contains("public.capture_entries");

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
  }
}
