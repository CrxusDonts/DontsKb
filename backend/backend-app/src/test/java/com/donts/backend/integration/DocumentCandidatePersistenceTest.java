package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.persistence.content.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.*;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 只接受显式专用TEST_DATABASE_URL；测试脚本创建并清理自身临时容器。
 */
@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/rich_content_test_[a-f0-9]+")
class DocumentCandidatePersistenceTest {
  static DataSource source;
  static SqlSessionFactory sessions;
  static final String OWNER = "00000000-0000-4000-8000-000000000011";
  static final String TASK = "00000000-0000-4000-8000-000000000012";

  @BeforeAll
  static void schema() throws Exception {
    String url = Objects.requireNonNull(System.getenv("TEST_DATABASE_URL"));
    source =
        new DriverManagerDataSource(
            url,
            Objects.requireNonNull(System.getenv("TEST_DATABASE_USER")),
            Objects.requireNonNull(System.getenv("TEST_DATABASE_PASSWORD")));
    try (Connection c = source.getConnection();
        Statement s = c.createStatement();
        ResultSet r =
            s.executeQuery(
                "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")) {
      assertThat(r.next()).isTrue();
      assertThat(r.getInt(1)).as("Only a fresh dedicated test database may be migrated").isZero();
    }
    org.flywaydb.core.api.configuration.FluentConfiguration configuration =
        Flyway.configure()
            .dataSource(source)
            .cleanDisabled(true)
            .locations("classpath:db/migration");
    if (System.getenv("RICH_TEST_SCHEMA_TARGET") != null) {
      configuration.target(System.getenv("RICH_TEST_SCHEMA_TARGET"));
    }
    configuration.load().migrate();
    try (Connection c = source.getConnection();
        Statement s = c.createStatement()) {
      s.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES ('"
              + OWNER
              + "','rich_content_test_owner','fixture-unused')");
      s.execute(
          "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES('test-model','openai-compatible','https://example.invalid','server-primary')");
      s.execute(
          "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES('test-model','test-model','fixture','v')");
      s.execute(
          "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES('00000000-0000-4000-8000-000000000013','"
              + OWNER
              + "','00000000-0000-4000-8000-000000000014','Tavily test')");
      s.execute(
          "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,kind,model_id,model_version) VALUES('"
              + TASK
              + "','00000000-0000-4000-8000-000000000013','"
              + OWNER
              + "','00000000-0000-4000-8000-000000000015','fixture','test','test','blocked','agent','test-model','v')");
    }
    Configuration mybatis =
        new Configuration(
            new Environment("rich-content-isolated-test", new JdbcTransactionFactory(), source));
    mybatis.setMapUnderscoreToCamelCase(true);
    mybatis.setArgNameBasedConstructorAutoMapping(true);
    mybatis.addMapper(DocumentCandidateMapper.class);
    mybatis.addMapper(ModelReferenceMapper.class);
    mybatis.addMapper(ModelToolCallMapper.class);
    mybatis.addMapper(DocumentArtifactMapper.class);
    sessions = new SqlSessionFactoryBuilder().build(mybatis);
  }

  RunLease scope(long revision) {
    return RunLease.builder().ownerId(OWNER).taskId(TASK).goalRevision(revision).build();
  }

  DocumentCandidate candidate(String id, int version) {
    CandidateView view =
        CandidateView.builder()
            .status("ready")
            .candidateId(id)
            .candidateVersion(version)
            .digest("a".repeat(64))
            .issues(List.of())
            .warnings(List.of())
            .repairAttemptsRemaining(2)
            .build();
    return DocumentCandidate.builder()
        .id(id)
        .ownerId(OWNER)
        .taskId(TASK)
        .goalRevision(1)
        .targetKey("new")
        .version(version)
        .state(CandidateState.READY)
        .inputHash("b".repeat(64))
        .attempts(version)
        .payload("{}")
        .view(view)
        .build();
  }

  @Test
  void modelReferenceIsDurableAndSameVersionReusesOpaqueIdentity() {
    ModelReference first =
        ModelReference.builder()
            .ref(UUID.randomUUID().toString())
            .kind("candidate")
            .ownerId(OWNER)
            .taskId(TASK)
            .goalRevision(1)
            .objectId(UUID.randomUUID().toString())
            .version(1)
            .digest("d".repeat(64))
            .build();
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisModelReferenceStore(session.getMapper(ModelReferenceMapper.class));
      assertThat(store.insert(first)).isEqualTo(first);
    }
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisModelReferenceStore(session.getMapper(ModelReferenceMapper.class));
      assertThat(store.find(first.ref())).contains(first);
      var retry = first.toBuilder().ref(UUID.randomUUID().toString()).build();
      assertThat(store.insert(retry)).isEqualTo(first);
    }
  }

  @Test
  void modelReferenceResolutionChecksOwnersGoalsAndRuns() {
    var lease = scope(17).toBuilder().runId("first").build();
    var fence =
        new com.donts.backend.agent.application.task.port.TaskFence() {
          @Override
          public <T> T fenced(RunLease scoped, java.util.function.Supplier<T> action) {
            return action.get();
          }

          @Override
          public void assertActive(RunLease scoped) {}
        };
    String ref;
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisModelReferenceStore(session.getMapper(ModelReferenceMapper.class));
      var references =
          new com.donts.backend.agent.application.content.ModelReferences(store, fence);
      ref = references.issue(lease, "candidate", UUID.randomUUID().toString(), 1, "digest").ref();
    }
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisModelReferenceStore(session.getMapper(ModelReferenceMapper.class));
      var references =
          new com.donts.backend.agent.application.content.ModelReferences(store, fence);
      assertThat(
              references.resolve(lease.toBuilder().runId("second").build(), ref, "candidate").ref())
          .isEqualTo(ref);
      assertThatThrownBy(() -> references.resolve(scope(18), ref, "candidate"))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThatThrownBy(
              () ->
                  references.resolve(
                      lease.toBuilder().ownerId(UUID.randomUUID().toString()).build(),
                      ref,
                      "candidate"))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThatThrownBy(() -> references.resolve(lease, ref + "x", "candidate"))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    }
  }

  @Test
  void rawToolCallFingerprintSurvivesSessionsAndRejectsChangedInput() {
    var fence =
        new com.donts.backend.agent.application.task.port.TaskFence() {
          @Override
          public <T> T fenced(RunLease scoped, java.util.function.Supplier<T> action) {
            return action.get();
          }

          @Override
          public void assertActive(RunLease scoped) {}
        };
    var lease = scope(21);
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisModelToolCallStore(session.getMapper(ModelToolCallMapper.class));
      var calls = new com.donts.backend.agent.application.content.ModelToolCalls(store, fence);
      calls.claim(
          lease,
          "stable-call",
          "prepare_document_create",
          Map.of("body", Map.of("artifactRef", "old")));
    }
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisModelToolCallStore(session.getMapper(ModelToolCallMapper.class));
      var calls = new com.donts.backend.agent.application.content.ModelToolCalls(store, fence);
      calls.claim(
          lease.toBuilder().runId("different-run").build(),
          "stable-call",
          "prepare_document_create",
          Map.of("body", Map.of("artifactRef", "old")));
      assertThatThrownBy(
              () ->
                  calls.claim(
                      lease, "stable-call", "prepare_document_create", Map.of("body", "changed")))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThatThrownBy(
              () ->
                  calls.claim(
                      lease,
                      "stable-call",
                      "prepare_document_edit",
                      Map.of("body", Map.of("artifactRef", "old"))))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(store.find(scope(22), "stable-call")).isEmpty();
      assertThat(
              store.find(
                  lease.toBuilder().ownerId(UUID.randomUUID().toString()).build(), "stable-call"))
          .isEmpty();
    }
  }

  @Test
  void abandonedCandidatePersistsAndReleasesTheActiveTarget() {
    try (SqlSession session = sessions.openSession(true)) {
      var store =
          new MybatisDocumentCandidateStore(session.getMapper(DocumentCandidateMapper.class));
      String id = UUID.randomUUID().toString();
      var first = candidate(id, 1);
      store.save(first);
      var abandoned =
          first.toBuilder()
              .state(com.donts.backend.agent.application.content.dto.CandidateState.ABANDONED)
              .abandonReason("cannot complete")
              .build();
      store.save(abandoned);
      assertThat(store.find(scope(1), id)).contains(abandoned);
      assertThatThrownBy(() -> store.save(candidate(id, 2)))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      store.save(candidate(UUID.randomUUID().toString(), 1));
    }
  }

  @Test
  void snapshotsVersionsAndCallsRemainScopedAndReplayable() throws Exception {
    String id = UUID.randomUUID().toString();
    try (SqlSession session = sessions.openSession(true)) {
      var store =
          new MybatisDocumentCandidateStore(session.getMapper(DocumentCandidateMapper.class));
      var first = candidate(id, 1);
      store.save(first);
      assertThat(store.find(scope(1), id)).contains(first);
      var next = candidate(id, 2);
      store.save(next);
      assertThat(store.find(scope(1), id).orElseThrow().version()).isEqualTo(2);
      assertThat(store.findVersion(scope(1), id, 1)).contains(first);
      assertThat(store.findVersion(scope(2), id, 1)).isEmpty();
      assertThat(
              store.findVersion(
                  scope(1).toBuilder().ownerId(UUID.randomUUID().toString()).build(), id, 1))
          .isEmpty();
      assertThatThrownBy(() -> store.save(candidate(id, 2)))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(store.find(scope(2), id)).isEmpty();
      assertThat(store.find(scope(1).toBuilder().ownerId(UUID.randomUUID().toString()).build(), id))
          .isEmpty();
      CandidateCall call = new CandidateCall("c".repeat(64), "{\"status\":\"ready\"}");
      store.record(scope(1), "call", call);
      store.record(scope(1), "call", call);
      assertThat(store.call(scope(1), "call")).contains(call);
      assertThat(store.call(scope(2), "call")).isEmpty();
    }
    try (Connection c = source.getConnection();
        var stmt =
            c.prepareStatement(
                "SELECT count(*) FROM agent_document_candidate_versions WHERE candidate_id=?")) {
      stmt.setString(1, id);
      try (var rows = stmt.executeQuery()) {
        assertThat(rows.next()).isTrue();
        assertThat(rows.getInt(1)).isEqualTo(2);
      }
    }
  }

  @Test
  void repairBudgetsAndTrustedSystemDecisionsAreDurable() {
    try (SqlSession session = sessions.openSession(true)) {
      var store =
          new MybatisDocumentCandidateStore(session.getMapper(DocumentCandidateMapper.class));
      for (int i = 0; i < 6; i++) store.reserveRepair(scope(3));
      assertThat(store.repairs(scope(3))).isEqualTo(6);
      assertThatThrownBy(() -> store.reserveRepair(scope(3)))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(store.repairs(scope(4))).isZero();
      store.systemDecision(scope(3), "invalid-approval", "{\"status\":\"needs_correction\"}");
      assertThat(store.systemDecisions(scope(3)))
          .containsEntry("invalid-approval", "{\"status\":\"needs_correction\"}");
      assertThat(store.systemDecisions(scope(4))).isEmpty();
    }
  }

  @Test
  void v2RepairLimitsAndStoppedArtifactUseRealConditionalUpdates() {
    try (SqlSession session = sessions.openSession(true)) {
      var candidates =
          new MybatisDocumentCandidateStore(session.getMapper(DocumentCandidateMapper.class));
      var lease = scope(19).toBuilder().runId("run").fencing(1).build();
      for (int i = 0; i < 8; i++) candidates.reserveRepair(lease, 8);
      assertThat(candidates.repairs(lease)).isEqualTo(8);
      assertThatThrownBy(() -> candidates.reserveRepair(lease, 8))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      var candidate =
          candidate(UUID.randomUUID().toString(), 1).toBuilder()
              .goalRevision(19)
              .targetKey("stop-v2")
              .state(CandidateState.INVALID)
              .build();
      candidates.save(candidate);
      var stoppedCandidate = candidate.toBuilder().state(CandidateState.STOPPED).build();
      candidates.save(stoppedCandidate);
      assertThat(candidates.find(lease, candidate.id())).contains(stoppedCandidate);
      assertThatThrownBy(() -> candidates.save(candidate))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      var artifacts =
          new MybatisDocumentArtifactStore(session.getMapper(DocumentArtifactMapper.class));
      for (int i = 0; i < 8; i++) artifacts.reserve(lease, 0, true, 8);
      assertThatThrownBy(() -> artifacts.reserve(lease, 0, true, 8))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      var invalid =
          com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
              .id(UUID.randomUUID().toString())
              .ownerId(OWNER)
              .taskId(TASK)
              .goalRevision(19)
              .version(1)
              .callId("stop-v2")
              .inputHash("a".repeat(64))
              .runId("run")
              .fencing(1)
              .kind(com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.HTML)
              .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.INVALID)
              .build();
      artifacts.save(invalid);
      var stopped =
          invalid.toBuilder()
              .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.STOPPED)
              .build();
      artifacts.save(stopped);
      assertThat(artifacts.find(lease, invalid.id())).contains(stopped);
      assertThatThrownBy(() -> artifacts.save(invalid))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    }
  }

  @Test
  void concurrentCorrectionsCannotOverwriteTheSameCandidateVersion() throws Exception {
    String id = UUID.randomUUID().toString();
    try (var session = sessions.openSession(true)) {
      var store =
          new MybatisDocumentCandidateStore(session.getMapper(DocumentCandidateMapper.class));
      store.save(candidate(id, 1).toBuilder().targetKey("concurrent").build());
    }
    var barrier = new CyclicBarrier(2);
    var outcomes = new ArrayList<Future<Boolean>>();
    try (var executor = Executors.newFixedThreadPool(2)) {
      for (String payload : List.of("{\"winner\":1}", "{\"winner\":2}")) {
        outcomes.add(
            executor.submit(
                () -> {
                  try (var session = sessions.openSession(true)) {
                    var store =
                        new MybatisDocumentCandidateStore(
                            session.getMapper(DocumentCandidateMapper.class));
                    var expected = store.find(scope(1), id).orElseThrow();
                    assertThat(expected.version()).isEqualTo(1);
                    barrier.await(5, TimeUnit.SECONDS);
                    var changed = expected.toBuilder().version(2).payload(payload).build();
                    try {
                      store.save(changed);
                      return true;
                    } catch (com.donts.backend.common.error.BusinessException conflict) {
                      assertThat(conflict.getCode())
                          .isEqualTo(com.donts.backend.common.error.ErrorCode.OPERATION_CONFLICT);
                      return false;
                    }
                  }
                }));
      }
      int winners = 0;
      for (var result : outcomes) {
        if (result.get(10, TimeUnit.SECONDS)) {
          winners++;
        }
      }
      assertThat(winners).isEqualTo(1);
    }
    try (var session = sessions.openSession(true)) {
      var store =
          new MybatisDocumentCandidateStore(session.getMapper(DocumentCandidateMapper.class));
      assertThat(store.find(scope(1), id).orElseThrow().version()).isEqualTo(2);
    }
  }

  @Test
  void artifactVersionsBudgetAndOwnerScopeAreDurable() {
    try (SqlSession session = sessions.openSession(true)) {
      var store = new MybatisDocumentArtifactStore(session.getMapper(DocumentArtifactMapper.class));
      var lease = scope(9).toBuilder().runId("run").fencing(1).build();
      store.reserve(lease, 1024, false, 6);
      String id = UUID.randomUUID().toString();
      var first =
          com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
              .id(id)
              .ownerId(OWNER)
              .taskId(TASK)
              .goalRevision(9)
              .version(1)
              .callId("call")
              .inputHash("f".repeat(64))
              .runId("run")
              .fencing(1)
              .kind(com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.HTML)
              .state(
                  com.donts.backend.agent.application.content.artifact.dto.ArtifactState.PREPARING)
              .reservedBytes(1024)
              .build();
      store.save(first);
      assertThat(store.call(lease, "call")).contains(first);
      assertThat(store.find(lease.toBuilder().ownerId(UUID.randomUUID().toString()).build(), id))
          .isEmpty();
      var ready =
          first.toBuilder()
              .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.READY)
              .build();
      store.save(ready);
      assertThat(store.find(lease, id)).contains(ready);
      assertThatThrownBy(() -> store.save(first))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThatThrownBy(() -> store.reserve(lease, 50L * 1024 * 1024, false, 6))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    }
  }
}
