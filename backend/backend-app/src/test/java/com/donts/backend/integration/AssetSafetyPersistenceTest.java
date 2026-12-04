package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.application.TemporaryAssets;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.*;
import com.donts.backend.identity.api.IdentityApi;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=true"})
@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/agent_sandbox_test_[a-f0-9]+")
class AssetSafetyPersistenceTest {
  @Autowired AssetUploadApi uploads;
  @Autowired AssetMaintenanceApi temporary;
  @Autowired AssetUploadRequests requests;
  @Autowired EphemeralObjects ledger;
  @Autowired ObjectStorage storage;
  @Autowired IdentityApi identity;
  @Autowired JdbcTemplate jdbc;
  @Autowired org.apache.ibatis.session.SqlSessionFactory sessions;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    SandboxDatabase.configure(registry);
  }

  String owner() {
    return identity
        .initialize(
            "asset-safe-" + UUID.randomUUID().toString().substring(0, 8),
            "isolated-assets-password")
        .id();
  }

  TaskFilePlacement runPlace(String file) {
    return new TaskFilePlacement(
        UUID.randomUUID().toString(),
        UUID.randomUUID().toString(),
        TaskFileArea.RUNS,
        UUID.randomUUID().toString(),
        file);
  }

  @Test
  void settledHistoryDoesNotGetScannedAgainOnEveryOrphanPoll() throws Exception {
    String owner = owner();
    String prefix =
        "agent/"
            + owner
            + "/conversations/"
            + UUID.randomUUID()
            + "/tasks/"
            + UUID.randomUUID()
            + "/runs/";
    jdbc.update(
        """
        WITH ids AS (SELECT gen_random_uuid()::text AS id FROM generate_series(1,10000)), requests AS (
          INSERT INTO asset_upload_requests(owner_id,operation_id,asset_id,prepared,created_at,managed_key,managed_state,temporary_area,temporary_deadline,temporary_after)
          SELECT ?,id,id,jsonb_build_object('id',id,'ownerId',?,'objectKey',?||id||'/execution.json','fileName','execution.json',
            'contentType','application/json','size',0,'sha256',repeat('0',64),'state','STORED','createdAt',now()-interval '8 days'),
            now()-interval '8 days',?||id||'/execution.json','expired','runs',now()-interval '1 day',now()-interval '1 day'
          FROM ids RETURNING asset_id,owner_id,operation_id,managed_key
        ) INSERT INTO asset_ephemeral_objects(id,owner_id,operation_id,object_key,file_name,content_type,state,size_bytes,sha256,created_at,expires_at)
        SELECT asset_id,owner_id,operation_id,managed_key,'execution.json','application/json','expired',0,repeat('0',64),now()-interval '8 days',now()-interval '1 day' FROM requests
        """,
        owner,
        owner,
        prefix,
        prefix);
    jdbc.execute("ANALYZE asset_upload_requests");
    jdbc.execute("ANALYZE asset_ephemeral_objects");
    var statement =
        sessions
            .getConfiguration()
            .getMappedStatement(
                "com.donts.backend.asset.infrastructure.persistence.uploadrequest.AssetUploadMapper.expiredUnpublishedTemporary");
    var bound = statement.getBoundSql(Map.of("now", Instant.now(), "limit", 32));
    try (var connection = jdbc.getDataSource().getConnection();
        var explain =
            connection.prepareStatement("EXPLAIN (ANALYZE,FORMAT JSON) " + bound.getSql())) {
      int index = 0;
      for (var parameter : bound.getParameterMappings()) {
        if (parameter.getProperty().equals("limit")) {
          explain.setInt(++index, 32);
        } else {
          explain.setTimestamp(++index, java.sql.Timestamp.from(Instant.now()));
        }
      }
      try (var result = explain.executeQuery()) {
        result.next();
        String json = result.getString(1);
        if (System.getenv("TEST_EVIDENCE_DIR") != null) {
          java.nio.file.Files.writeString(
              java.nio.file.Path.of(System.getenv("TEST_EVIDENCE_DIR"), "orphan-query-plan.json"),
              json);
        }
        Object tree = com.donts.backend.common.json.JsonUtils.fromJson(json, List.class);
        assertThat(scannedRequests(tree)).isLessThan(100);
      }
    }
  }

  private long scannedRequests(Object value) {
    long rows = 0;
    if (value instanceof Map<?, ?> map) {
      if ("asset_upload_requests".equals(map.get("Relation Name"))) {
        rows = ((Number) map.get("Actual Rows")).longValue();
        if (map.get("Rows Removed by Filter") instanceof Number removed) {
          rows += removed.longValue();
        }
        rows *= ((Number) map.get("Actual Loops")).longValue();
      }
      for (Object child : map.values()) {
        rows += scannedRequests(child);
      }
    } else if (value instanceof List<?> list) {
      for (Object child : list) {
        rows += scannedRequests(child);
      }
    }
    return rows;
  }

  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void aDifferentOperationCannotClaimTheSamePermanentDestination(boolean sameBytes) {
    String owner = owner();
    var placement =
        new ArtifactFilePlacement(
            UUID.randomUUID().toString(), 1, ArtifactFileArea.SOURCE, "main.py");
    var first =
        uploads.uploadOnce(
            owner,
            UUID.randomUUID().toString(),
            placement,
            "main.py",
            "text/plain",
            new byte[] {1, 2});
    assertThatThrownBy(
            () ->
                uploads.uploadOnce(
                    owner,
                    UUID.randomUUID().toString(),
                    placement,
                    "main.py",
                    "text/plain",
                    sameBytes ? new byte[] {1, 2} : new byte[] {3, 4}))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThat(storage.read(AssetObjectKeys.key(owner, placement), 2)).containsExactly(1, 2);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM assets WHERE owner_id=?", Integer.class, owner))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT placement->>'area' FROM asset_placements WHERE asset_id=?",
                String.class,
                first.id()))
        .isEqualTo("source");
  }

  @Test
  void concurrentOperationsGetOneReceiptAndOneConflict() throws Exception {
    String owner = owner();
    var placement =
        new ArtifactFilePlacement(
            UUID.randomUUID().toString(), 1, ArtifactFileArea.SOURCE, "main.py");
    var start = new CountDownLatch(1);
    List<Object> results = new ArrayList<>();
    try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
      List<Future<Object>> futures = new ArrayList<>();
      for (int i = 0; i < 2; i++) {
        futures.add(
            executor.submit(
                () -> {
                  start.await();
                  try {
                    return uploads.uploadOnce(
                        owner,
                        UUID.randomUUID().toString(),
                        placement,
                        "main.py",
                        "text/plain",
                        new byte[] {1, 2});
                  } catch (RuntimeException failure) {
                    return failure;
                  }
                }));
      }
      start.countDown();
      for (var result : futures) {
        results.add(result.get(20, TimeUnit.SECONDS));
      }
    }
    assertThat(results).filteredOn(AssetApi.AssetView.class::isInstance).hasSize(1);
    assertThat(results)
        .filteredOn(BusinessException.class::isInstance)
        .singleElement()
        .satisfies(
            error ->
                assertThat(((BusinessException) error).getCode())
                    .isEqualTo(ErrorCode.OPERATION_CONFLICT));
  }

  @Test
  void expiredDestinationCannotBeRecreatedByAnotherOperation() {
    String owner = owner();
    var placement = runPlace("execution.json");
    var first =
        temporary.putTemporary(
            owner,
            UUID.randomUUID().toString(),
            placement,
            "execution.json",
            "application/json",
            new byte[] {1, 2});
    temporary.expireTemporary(owner, UUID.randomUUID().toString(), first.id());
    Throwable error =
        catchThrowable(
            () ->
                temporary.putTemporary(
                    owner,
                    UUID.randomUUID().toString(),
                    placement,
                    "execution.json",
                    "application/json",
                    new byte[] {1, 2}));
    org.junit.jupiter.api.Assertions.assertAll(
        () ->
            assertThat(error)
                .isInstanceOfSatisfying(
                    BusinessException.class,
                    e -> assertThat(e.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT)),
        () -> assertThat(storage.exists(AssetObjectKeys.key(owner, placement))).isFalse());
  }

  @Test
  void recoveryOfAReservedButMissingObjectDoesNotInventStoredBytes() {
    String owner = owner(), operation = UUID.randomUUID().toString();
    var placement = runPlace("pending.log");
    var unavailable = mock(ObjectStorage.class);
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(unavailable)
        .putNew(any(), any(), any());
    when(unavailable.read(any(), anyLong())).thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    var failed =
        new TemporaryAssets(
            ledger,
            requests,
            unavailable,
            Clock.systemUTC(),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    assertThatThrownBy(
            () ->
                failed.putTemporary(
                    owner, operation, placement, "pending.log", "text/plain", new byte[] {1}))
        .isInstanceOf(BusinessException.class);
    var reserved = requests.find(owner, operation).orElseThrow();
    assertThat(temporary.recoverTemporary(owner, operation)).isEmpty();
    assertThat(ledger.find(owner, reserved.id())).isEmpty();
    var result =
        temporary.putTemporary(
            owner, operation, placement, "pending.log", "text/plain", new byte[] {1});
    assertThat(result.state()).isEqualTo("stored");
    assertThat(temporary.readTemporary(owner, result.id()).bytes()).containsExactly(1);
  }

  @Test
  void anExpiredMissingUploadTerminatesWithoutEverPublishingStored() {
    String owner = owner(), operation = UUID.randomUUID().toString();
    var placement = runPlace("pending.log");
    var unavailable = mock(ObjectStorage.class);
    doThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE))
        .when(unavailable)
        .putNew(any(), any(), any());
    when(unavailable.read(any(), anyLong())).thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    var old =
        new TemporaryAssets(
            ledger,
            requests,
            unavailable,
            Clock.fixed(Instant.now().minus(Duration.ofDays(8)), ZoneOffset.UTC),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    catchThrowable(
        () ->
            old.putTemporary(
                owner, operation, placement, "pending.log", "text/plain", new byte[] {1}));
    var recovered = temporary.recoverTemporary(owner, operation).orElseThrow();
    assertThat(recovered.state()).isEqualTo("expired");
    assertThat(
            temporary
                .putTemporary(
                    owner, operation, placement, "pending.log", "text/plain", new byte[] {1})
                .state())
        .isEqualTo("expired");
    assertThat(storage.exists(AssetObjectKeys.key(owner, placement))).isFalse();
  }

  @Test
  void orphanRecoveryAcceptsEveryLegalRunRelativePath() {
    String owner = owner(), operation = UUID.randomUUID().toString();
    var placement = runPlace("reports/extra.log");
    var failing = mock(EphemeralObjects.class);
    when(failing.find(any(), any())).thenReturn(Optional.empty());
    doThrow(new IllegalStateException("metadata unavailable")).when(failing).publish(any());
    var old =
        new TemporaryAssets(
            failing,
            requests,
            storage,
            Clock.fixed(Instant.now().minus(Duration.ofDays(8)), ZoneOffset.UTC),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    assertThatThrownBy(
            () ->
                old.putTemporary(
                    owner, operation, placement, "extra.log", "text/plain", new byte[] {1}))
        .isInstanceOf(RuntimeException.class);
    jdbc.update(
        "UPDATE asset_upload_requests SET created_at=now()-interval '8 days' WHERE owner_id=? AND operation_id=?",
        owner,
        operation);
    assertThat(storage.exists(AssetObjectKeys.key(owner, placement))).isTrue();
    temporary.expireDue();
    assertThat(storage.exists(AssetObjectKeys.key(owner, placement))).isFalse();
  }
}
