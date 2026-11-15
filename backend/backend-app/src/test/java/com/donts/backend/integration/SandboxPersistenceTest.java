package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.infrastructure.persistence.codeartifact.*;
import com.donts.backend.agent.infrastructure.persistence.sandbox.*;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.*;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/agent_sandbox_test_[a-f0-9]+")
class SandboxPersistenceTest {
  @Test
  void ownerSlotVersionCasAndOperationSurviveReopening() throws Exception {
    var source =
        new DriverManagerDataSource(
            System.getenv("TEST_DATABASE_URL"),
            System.getenv("TEST_DATABASE_USER"),
            System.getenv("TEST_DATABASE_PASSWORD"));
    var migration =
        Flyway.configure()
            .dataSource(source)
            .cleanDisabled(true)
            .locations("classpath:db/migration");
    if (System.getenv("SANDBOX_TEST_SCHEMA_TARGET") != null) {
      migration.target(System.getenv("SANDBOX_TEST_SCHEMA_TARGET"));
    }
    migration.load().migrate();
    String owner = UUID.randomUUID().toString(),
        other = UUID.randomUUID().toString(),
        conv = UUID.randomUUID().toString(),
        task = UUID.randomUUID().toString(),
        run = UUID.randomUUID().toString();
    try (var c = source.getConnection();
        var s = c.createStatement()) {
      s.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES('"
              + owner
              + "','sandbox_owner','fixture'),('"
              + other
              + "','sandbox_other','fixture')");
      s.execute(
          "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES('sandbox','openai-compatible','http://unused','server-primary')");
      s.execute(
          "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES('sandbox','sandbox','unused','sandbox')");
      s.execute(
          "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES('"
              + conv
              + "','"
              + owner
              + "','"
              + UUID.randomUUID()
              + "','test')");
      s.execute(
          "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,model_id,model_version) VALUES('"
              + task
              + "','"
              + conv
              + "','"
              + owner
              + "','"
              + UUID.randomUUID()
              + "','digest','goal','goal','running','sandbox','sandbox')");
      s.execute(
          "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until) VALUES('"
              + run
              + "','"
              + task
              + "',1,'running',now()+interval '30 seconds')");
    }
    var config =
        new Configuration(new Environment("sandbox", new JdbcTransactionFactory(), source));
    config.setMapUnderscoreToCamelCase(true);
    config.setArgNameBasedConstructorAutoMapping(true);
    config.addMapper(com.donts.backend.agent.infrastructure.persistence.task.AgentMapper.class);
    config.addMapper(SandboxMapper.class);
    config.addMapper(CodeArtifactMapper.class);
    var sessions = new SqlSessionFactoryBuilder().build(config);
    String artifact = UUID.randomUUID().toString();
    String draft = UUID.randomUUID().toString();
    try (var session = sessions.openSession(true)) {
      var sandboxes =
          new MybatisSandboxStore(
              session.getMapper(SandboxMapper.class),
              session.getMapper(
                  com.donts.backend.agent.infrastructure.persistence.task.AgentMapper.class),
              new com.donts.backend.agent.infrastructure.persistence.conversation
                  .ConversationEvents(
                  session.getMapper(
                      com.donts.backend.agent.infrastructure.persistence.task.AgentMapper.class),
                  new com.donts.backend.agent.infrastructure.events.EventSignal()));
      sandboxes.admit(owner, task, new ExecutionInputs(List.of(), null), "fixed-template");
      assertThat(sandboxes.options(owner, task)).isEqualTo(ExecutionInputs.empty());
      assertThat(sandboxes.options(other, task)).isEqualTo(ExecutionInputs.empty());
      var sandbox =
          SandboxRun.builder()
              .credentialVersion("version")
              .id(UUID.randomUUID().toString())
              .ownerId(owner)
              .taskId(task)
              .agentRunId(run)
              .goalRevision(1)
              .fencing(1)
              .epoch(1)
              .templateId("fixed-template")
              .operationId(UUID.randomUUID().toString())
              .status("unknown")
              .outcome("creation_dispatched")
              .deadline(Instant.now().plusSeconds(60))
              .executionStatus("not_run")
              .revision(1)
              .build();
      sandboxes.insert(sandbox);
      assertThat(sandboxes.cleanupCandidates()).isEmpty();
      assertThat(sandboxes.claimCleanup(sandbox.id())).isPresent();
      assertThat(sandboxes.claimCleanup(sandbox.id())).isEmpty();
      assertThat(sandboxes.activeOwner(owner)).isPresent();
      assertThat(sandboxes.activeOwner(other)).isEmpty();
      assertThatThrownBy(
              () ->
                  sandboxes.insert(
                      sandbox.toBuilder()
                          .id(UUID.randomUUID().toString())
                          .operationId(UUID.randomUUID().toString())
                          .build()))
          .isInstanceOf(RuntimeException.class);
      assertThat(sandboxes.save(sandbox.toBuilder().status("closed").revision(2).build(), 0))
          .isFalse();
      assertThat(sandboxes.save(sandbox.toBuilder().status("closed").revision(2).build(), 1))
          .isTrue();
      Instant extended =
          sandbox.deadline().plusSeconds(300).truncatedTo(java.time.temporal.ChronoUnit.MICROS);
      assertThat(
              sandboxes.save(
                  sandbox.toBuilder().status("closed").revision(3).deadline(extended).build(), 2))
          .isTrue();
      try (Connection check = source.getConnection();
          PreparedStatement query =
              check.prepareStatement("SELECT deadline FROM agent_sandbox_runs WHERE id=?")) {
        query.setString(1, sandbox.id());
        try (ResultSet row = query.executeQuery()) {
          assertThat(row.next()).isTrue();
          assertThat(row.getTimestamp(1).toInstant()).isEqualTo(extended);
        }
      }
      var active =
          sandbox.toBuilder()
              .id(UUID.randomUUID().toString())
              .operationId(UUID.randomUUID().toString())
              .status("running")
              .remoteId("owned-remote")
              .deadline(Instant.now().plusSeconds(90))
              .revision(1)
              .build();
      sandboxes.insert(active);
      var renewed =
          active.toBuilder().deadline(active.deadline().plusSeconds(500)).revision(2).build();
      var racedStore =
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.sandbox.port.SandboxStore.class,
              org.mockito.AdditionalAnswers.delegatesTo(sandboxes));
      var race = new java.util.concurrent.atomic.AtomicBoolean();
      org.mockito.Mockito.doAnswer(
              call -> {
                SandboxRun candidate = call.getArgument(0);
                long revision = call.getArgument(1);
                if (race.compareAndSet(false, true)) {
                  assertThat(sandboxes.save(renewed, 1)).isTrue();
                  return false;
                }
                return sandboxes.save(candidate, revision);
              })
          .when(racedStore)
          .save(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyLong());
      var remote =
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.sandbox.port.SandboxControl.class);
      var runs =
          new com.donts.backend.agent.application.sandbox.SandboxRuns(
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.task.port.TaskFence.class),
              racedStore,
              org.mockito.Mockito.mock(com.donts.backend.identity.api.ExecutionIdentity.class),
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.sandbox.port.SandboxAvailability.class),
              remote,
              java.time.Clock.systemUTC());
      runs.requestClose(owner, active.id(), "session_closed");
      var closed = sandboxes.find(owner, active.id()).orElseThrow();
      assertThat(closed.status()).isEqualTo("closed");
      assertThat(closed.deadline()).isEqualTo(renewed.deadline());
      org.mockito.Mockito.verify(remote).kill(owner, "version", "owned-remote");
      var budget =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.task.AgentMapper.class);
      for (int i = 0; i < 12; i++) {
        assertThat(budget.reserve(run)).isEqualTo(1);
      }
      assertThat(budget.reserve(run)).isZero();
      for (int i = 0; i < 32; i++) {
        assertThat(budget.reserveTool(run)).isEqualTo(1);
      }
      assertThat(budget.reserveTool(run)).isZero();
      assertThatThrownBy(() -> sandboxes.activate(other, task, "other-template"))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      sandboxes.activate(owner, task, "fixed-template");
      for (int i = 12; i < 30; i++) {
        assertThat(budget.reserve(run)).isEqualTo(1);
      }
      assertThat(budget.reserve(run)).isZero();
      for (int i = 32; i < 80; i++) {
        assertThat(budget.reserveTool(run)).isEqualTo(1);
      }
      assertThat(budget.reserveTool(run)).isZero();
      String ordinary = UUID.randomUUID().toString(), ordinaryRun = UUID.randomUUID().toString();
      try (var c = source.getConnection();
          var s = c.createStatement()) {
        s.execute(
            "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,model_id,model_version) VALUES('"
                + ordinary
                + "','"
                + conv
                + "','"
                + owner
                + "','"
                + UUID.randomUUID()
                + "','digest','ordinary','ordinary','queued','sandbox','sandbox')");
        s.execute(
            "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until) VALUES('"
                + ordinaryRun
                + "','"
                + ordinary
                + "',1,'running',now()+interval '30 seconds')");
      }
      for (int i = 0; i < 12; i++) {
        assertThat(budget.reserve(ordinaryRun)).isEqualTo(1);
      }
      assertThat(budget.reserve(ordinaryRun)).isZero();
      for (int i = 0; i < 32; i++) {
        assertThat(budget.reserveTool(ordinaryRun)).isEqualTo(1);
      }
      assertThat(budget.reserveTool(ordinaryRun)).isZero();
      try (var c = source.getConnection();
          var s = c.createStatement();
          var limits =
              s.executeQuery(
                  "SELECT agent_budget_limit('"
                      + ordinary
                      + "','millis'),agent_budget_limit('"
                      + task
                      + "','millis')")) {
        limits.next();
        assertThat(limits.getInt(1)).isEqualTo(300000);
        assertThat(limits.getInt(2)).isEqualTo(600000);
      }
      var store = new MybatisCodeArtifactStore(session.getMapper(CodeArtifactMapper.class));
      store.create(new CodeArtifactHeader(artifact, owner, "plot", 0, 0));
      assertThat(store.allocate(owner, artifact)).isEqualTo(1);
      assertThat(store.allocate(owner, artifact)).isEqualTo(2);
      var manifest =
          CodeArtifactManifest.builder()
              .title("plot")
              .entrypoint("main.py")
              .runtime("python")
              .templateId("fixed-template")
              .files(
                  List.of(
                      new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                      new CodeArtifactFile(
                          CodeFileRole.ENVIRONMENT, "runtime.json", "runtime.json", null, null)))
              .build();
      var version =
          CodeArtifactVersion.builder()
              .id(draft)
              .ownerId(owner)
              .taskId(task)
              .conversationId(conv)
              .runId(run)
              .goalRevision(1)
              .artifactId(artifact)
              .version(1)
              .baseVersion(0)
              .manifest(manifest)
              .manifestHash("a".repeat(64))
              .files(manifest.files())
              .state("preparing")
              .executionStatus("not_run")
              .createdAt(Instant.now())
              .build();
      store.insert(version);
      store.bindOperation(owner, task, "prepare", "hash", draft);
      assertThat(store.version(other, new CodeArtifactRef(artifact, 1))).isEmpty();
      assertThat(store.advance(owner, artifact, 0, 1, "first")).isTrue();
      assertThat(store.advance(owner, artifact, 0, 2, "conflict")).isFalse();
      assertThat(store.operationHash(owner, task, "prepare")).isEqualTo("hash");
    }
    try (var reopened = sessions.openSession(true)) {
      var store = new MybatisCodeArtifactStore(reopened.getMapper(CodeArtifactMapper.class));
      assertThat(store.operation(owner, task, "prepare").orElseThrow().id()).isEqualTo(draft);
      assertThat(store.header(owner, artifact, false).orElseThrow().latestVersion()).isEqualTo(1);
      assertThat(
              new MybatisSandboxStore(
                      reopened.getMapper(SandboxMapper.class),
                      reopened.getMapper(
                          com.donts.backend.agent.infrastructure.persistence.task.AgentMapper
                              .class),
                      new com.donts.backend.agent.infrastructure.persistence.conversation
                          .ConversationEvents(
                          reopened.getMapper(
                              com.donts.backend.agent.infrastructure.persistence.task.AgentMapper
                                  .class),
                          new com.donts.backend.agent.infrastructure.events.EventSignal()))
                  .activeOwner(owner))
          .isEmpty();
    }
  }
}
