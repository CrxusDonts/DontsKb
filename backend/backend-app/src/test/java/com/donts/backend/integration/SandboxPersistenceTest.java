package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.agent.infrastructure.persistence.sandbox.*;
import com.donts.backend.application.asset.CrossModuleAssetReferenceChecker;
import com.donts.backend.application.asset.CrossModuleAssetReferenceMapper;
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
    config.addMapper(com.donts.backend.agent.infrastructure.persistence.task.TaskMapper.class);
    config.addMapper(
        com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetMapper.class);
    config.addMapper(
        com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper.class);
    config.addMapper(SandboxMapper.class);
    var sessions = new SqlSessionFactoryBuilder().build(config);
    try (var session = sessions.openSession(true)) {
      var taskMapper =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.task.TaskMapper.class);
      var conversationMapper =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper
                  .class);
      var sandboxes =
          new MybatisSandboxStore(
              session.getMapper(SandboxMapper.class),
              taskMapper,
              conversationMapper,
              new com.donts.backend.agent.infrastructure.persistence.conversation
                  .ConversationEvents(
                  conversationMapper,
                  taskMapper,
                  new com.donts.backend.agent.infrastructure.events.EventSignal(),
                  null,
                  null));
      sandboxes.admit(owner, task, ExecutionInputs.empty(), "fixed-template");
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
              com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetMapper.class);
      var budgetTaskMapper =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.task.TaskMapper.class);
      var defaultLimits =
          com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimitResolver.resolve(
              budgetTaskMapper.findBudgetPolicyByTask(task));
      for (int i = 0; i < 12; i++) {
        assertThat(
                budget.reserveModelRun(
                    run, defaultLimits.modelRequests(), defaultLimits.activeMillis()))
            .isEqualTo(1);
      }
      assertThat(
              budget.reserveModelRun(
                  run, defaultLimits.modelRequests(), defaultLimits.activeMillis()))
          .isZero();
      for (int i = 0; i < 32; i++) {
        assertThat(
                budget.reserveToolRun(run, defaultLimits.toolCalls(), defaultLimits.activeMillis()))
            .isEqualTo(1);
      }
      assertThat(
              budget.reserveToolRun(run, defaultLimits.toolCalls(), defaultLimits.activeMillis()))
          .isZero();
      assertThatThrownBy(() -> sandboxes.activate(other, task, "other-template"))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      sandboxes.activate(owner, task, "fixed-template");
      var sandboxLimits =
          com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimitResolver.resolve(
              budgetTaskMapper.findBudgetPolicyByTask(task));
      for (int i = 12; i < 30; i++) {
        assertThat(
                budget.reserveModelRun(
                    run, sandboxLimits.modelRequests(), sandboxLimits.activeMillis()))
            .isEqualTo(1);
      }
      assertThat(
              budget.reserveModelRun(
                  run, sandboxLimits.modelRequests(), sandboxLimits.activeMillis()))
          .isZero();
      for (int i = 32; i < 80; i++) {
        assertThat(
                budget.reserveToolRun(run, sandboxLimits.toolCalls(), sandboxLimits.activeMillis()))
            .isEqualTo(1);
      }
      assertThat(
              budget.reserveToolRun(run, sandboxLimits.toolCalls(), sandboxLimits.activeMillis()))
          .isZero();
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
      var ordinaryLimits =
          com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimitResolver.resolve(
              budgetTaskMapper.findBudgetPolicyByTask(ordinary));
      for (int i = 0; i < 12; i++) {
        assertThat(
                budget.reserveModelRun(
                    ordinaryRun, ordinaryLimits.modelRequests(), ordinaryLimits.activeMillis()))
            .isEqualTo(1);
      }
      assertThat(
              budget.reserveModelRun(
                  ordinaryRun, ordinaryLimits.modelRequests(), ordinaryLimits.activeMillis()))
          .isZero();
      for (int i = 0; i < 32; i++) {
        assertThat(
                budget.reserveToolRun(
                    ordinaryRun, ordinaryLimits.toolCalls(), ordinaryLimits.activeMillis()))
            .isEqualTo(1);
      }
      assertThat(
              budget.reserveToolRun(
                  ordinaryRun, ordinaryLimits.toolCalls(), ordinaryLimits.activeMillis()))
          .isZero();
      assertThat(ordinaryLimits.activeMillis()).isEqualTo(300000);
      assertThat(sandboxLimits.activeMillis()).isEqualTo(600000);
    }
    try (var reopened = sessions.openSession(true)) {
      var reopenedTasks =
          reopened.getMapper(
              com.donts.backend.agent.infrastructure.persistence.task.TaskMapper.class);
      var reopenedConversations =
          reopened.getMapper(
              com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper
                  .class);
      assertThat(
              new MybatisSandboxStore(
                      reopened.getMapper(SandboxMapper.class),
                      reopenedTasks,
                      reopenedConversations,
                      new com.donts.backend.agent.infrastructure.persistence.conversation
                          .ConversationEvents(
                          reopenedConversations,
                          reopenedTasks,
                          new com.donts.backend.agent.infrastructure.events.EventSignal(),
                          null,
                          null))
                  .activeOwner(owner))
          .isEmpty();
    }
  }

  @Test
  void v6WorkspaceEvolutionPersistsOutputsIdleRunsAllowInternetAndEvents() throws Exception {
    var source =
        new DriverManagerDataSource(
            System.getenv("TEST_DATABASE_URL"),
            System.getenv("TEST_DATABASE_USER"),
            System.getenv("TEST_DATABASE_PASSWORD"));
    Flyway.configure()
        .dataSource(source)
        .cleanDisabled(true)
        .locations("classpath:db/migration")
        .load()
        .migrate();
    String owner = UUID.randomUUID().toString();
    String other = UUID.randomUUID().toString();
    String conv = UUID.randomUUID().toString();
    String task = UUID.randomUUID().toString();
    String run = UUID.randomUUID().toString();
    String asset1 = UUID.randomUUID().toString();
    String asset2 = UUID.randomUUID().toString();
    String asset3 = UUID.randomUUID().toString();
    try (var c = source.getConnection();
        var s = c.createStatement()) {
      s.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES('"
              + owner
              + "','v6_owner_"
              + owner.substring(0, 8)
              + "','fixture'),('"
              + other
              + "','v6_other_"
              + other.substring(0, 8)
              + "','fixture')");
      s.execute(
          "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES('"
              + conv
              + "','"
              + owner
              + "','"
              + UUID.randomUUID()
              + "','v6-test')");
      s.execute(
          "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,model_id,model_version) VALUES('"
              + task
              + "','"
              + conv
              + "','"
              + owner
              + "','"
              + UUID.randomUUID()
              + "','digest','v6-goal','v6-goal','running','v6-model','v6')");
      s.execute(
          "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until) VALUES('"
              + run
              + "','"
              + task
              + "',1,'running',now()+interval '30 seconds')");
      s.execute(
          "INSERT INTO assets(id,owner_id,object_key,file_name,content_type,size_bytes,sha256,state,created_at) VALUES('"
              + asset1
              + "','"
              + owner
              + "','agent/"
              + owner
              + "/v6/chart.png','chart.png','image/png',128,'"
              + "a".repeat(64)
              + "','stored',now()),('"
              + asset2
              + "','"
              + owner
              + "','agent/"
              + owner
              + "/v6/main.py','main.py','text/x-python',64,'"
              + "b".repeat(64)
              + "','stored',now()),('"
              + asset3
              + "','"
              + owner
              + "','agent/"
              + owner
              + "/v6/revised/chart.png','chart.png','image/png',256,'"
              + "c".repeat(64)
              + "','stored',now())");
    }
    var config =
        new Configuration(new Environment("sandbox-v6", new JdbcTransactionFactory(), source));
    config.setMapUnderscoreToCamelCase(true);
    config.setArgNameBasedConstructorAutoMapping(true);
    config.addMapper(com.donts.backend.agent.infrastructure.persistence.task.TaskMapper.class);
    config.addMapper(
        com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper.class);
    config.addMapper(SandboxMapper.class);
    config.addMapper(WorkspaceOutputMapper.class);
    config.addMapper(CrossModuleAssetReferenceMapper.class);
    config.addMapper(
        com.donts.backend.agent.infrastructure.persistence.serviceconfig.ToolServiceSettingsMapper
            .class);
    var sessions = new SqlSessionFactoryBuilder().build(config);
    try (var session = sessions.openSession(true)) {
      var serviceMapper =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.serviceconfig
                  .ToolServiceSettingsMapper.class);
      serviceMapper.initialize(owner, "e2b");
      assertThat(serviceMapper.lock(owner, "e2b")).isZero();
      var e2bVersion =
          com.donts.backend.agent.application.serviceconfig.dto.ToolServiceVersion.builder()
              .id(UUID.randomUUID().toString())
              .ownerId(owner)
              .provider("e2b")
              .revision(1)
              .enabled(true)
              .credential("enc-v1")
              .templateId("tpl-v6")
              .allowInternet(true)
              .build();
      serviceMapper.insert(e2bVersion);
      assertThat(serviceMapper.advance(e2bVersion, 0)).isEqualTo(1);
      var loadedE2b = serviceMapper.current(owner, "e2b");
      assertThat(loadedE2b).isNotNull();
      assertThat(loadedE2b.allowInternet()).isTrue();
      assertThat(loadedE2b.templateId()).isEqualTo("tpl-v6");
      assertThat(serviceMapper.version(owner, "e2b", e2bVersion.id()).allowInternet()).isTrue();

      serviceMapper.initialize(owner, "tavily");
      var tavilyVersion =
          com.donts.backend.agent.application.serviceconfig.dto.ToolServiceVersion.builder()
              .id(UUID.randomUUID().toString())
              .ownerId(owner)
              .provider("tavily")
              .revision(1)
              .enabled(true)
              .credential("enc-v1")
              .allowInternet(false)
              .build();
      serviceMapper.insert(tavilyVersion);
      assertThat(serviceMapper.advance(tavilyVersion, 0)).isEqualTo(1);
      assertThat(serviceMapper.current(owner, "tavily").allowInternet()).isFalse();

      var taskMapper =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.task.TaskMapper.class);
      var conversationMapper =
          session.getMapper(
              com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper
                  .class);
      var events =
          new com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents(
              conversationMapper,
              taskMapper,
              new com.donts.backend.agent.infrastructure.events.EventSignal(),
              null,
              null);
      var sandboxes =
          new MybatisSandboxStore(
              session.getMapper(SandboxMapper.class), taskMapper, conversationMapper, events);
      Instant now = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
      var sandbox =
          SandboxRun.builder()
              .credentialVersion(e2bVersion.id())
              .id(UUID.randomUUID().toString())
              .ownerId(owner)
              .conversationId(conv)
              .taskId(task)
              .agentRunId(run)
              .goalRevision(1)
              .fencing(1)
              .epoch(1)
              .templateId("tpl-v6")
              .operationId(UUID.randomUUID().toString())
              .status("running")
              .deadline(now.plusSeconds(600))
              .executionStatus("succeeded")
              .allowInternet(true)
              .revision(1)
              .build();
      sandboxes.insert(sandbox);
      var futureIdle = now.plusSeconds(300);
      assertThat(
              sandboxes.save(
                  sandbox.toBuilder().status("idle").idleUntil(futureIdle).revision(2).build(), 1))
          .isTrue();
      var activeIdle = sandboxes.activeOwner(owner).orElseThrow();
      assertThat(activeIdle.status()).isEqualTo("idle");
      assertThat(activeIdle.conversationId()).isEqualTo(conv);
      assertThat(activeIdle.allowInternet()).isTrue();
      assertThat(activeIdle.idleUntil()).isEqualTo(futureIdle);
      assertThat(sandboxes.cleanupCandidates()).noneMatch(r -> r.id().equals(sandbox.id()));
      assertThatThrownBy(
              () ->
                  sandboxes.insert(
                      sandbox.toBuilder()
                          .id(UUID.randomUUID().toString())
                          .operationId(UUID.randomUUID().toString())
                          .status("creating")
                          .build()))
          .isInstanceOf(RuntimeException.class);

      var expiredIdle = now.minusSeconds(10);
      assertThat(
              sandboxes.save(activeIdle.toBuilder().idleUntil(expiredIdle).revision(3).build(), 2))
          .isTrue();
      assertThat(sandboxes.cleanupCandidates()).anyMatch(r -> r.id().equals(sandbox.id()));
      assertThat(sandboxes.claimCleanup(sandbox.id())).isPresent();
      assertThat(
              sandboxes.save(
                  activeIdle.toBuilder().status("closed").idleUntil(null).revision(4).build(), 3))
          .isTrue();

      var outputs =
          new MybatisWorkspaceOutputStore(
              session.getMapper(WorkspaceOutputMapper.class),
              new ConversationReferenceRegistrar(conversationMapper));
      var scriptOut =
          WorkspaceOutputView.builder()
              .id(UUID.randomUUID().toString())
              .relativePath("main.py")
              .workspacePath("main.py")
              .fileName("main.py")
              .role("source")
              .contentType("text/x-python")
              .size(64)
              .sha256("b".repeat(64))
              .assetId(asset2)
              .sourceKind("auto_scan")
              .createdAt(now)
              .updatedAt(now)
              .build();
      var chartOut =
          WorkspaceOutputView.builder()
              .id(UUID.randomUUID().toString())
              .relativePath("outputs/chart.png")
              .workspacePath("outputs/chart.png")
              .fileName("chart.png")
              .role("output")
              .contentType("image/png")
              .size(128)
              .sha256("a".repeat(64))
              .assetId(asset1)
              .sourceKind("explicit")
              .createdAt(now)
              .updatedAt(now)
              .build();
      outputs.upsert(owner, conv, task, 1, sandbox.id(), scriptOut);
      outputs.upsert(owner, conv, task, 1, sandbox.id(), chartOut);
      outputs.upsert(
          owner,
          conv,
          task,
          1,
          sandbox.id(),
          chartOut.toBuilder()
              .role("source")
              .sourceKind("auto_scan")
              .updatedAt(now.plusSeconds(1))
              .build());
      var listed = outputs.list(owner, task, 1);
      assertThat(listed).hasSize(2);
      assertThat(listed.get(0).relativePath()).isEqualTo("outputs/chart.png");
      assertThat(listed.get(0).role()).isEqualTo("output");
      assertThat(listed.get(0).sourceKind()).isEqualTo("explicit");
      assertThat(listed.get(1).relativePath()).isEqualTo("main.py");
      assertThat(outputs.list(other, task, 1)).isEmpty();
      assertThat(outputs.findByPath(owner, task, 1, "outputs/chart.png")).isPresent();

      var revisedChart =
          chartOut.toBuilder()
              .assetId(asset3)
              .sha256("c".repeat(64))
              .size(256)
              .version(2)
              .updatedAt(now.plusSeconds(2))
              .build();
      assertThat(outputs.upsert(owner, conv, task, 1, sandbox.id(), revisedChart))
          .isEqualTo(revisedChart);
      var workspace = new WorkspaceOutputs(outputs, sandboxes, null, null, null, null, null, null);
      var originalRef =
          new OutputRef(task, chartOut.id(), 1, chartOut.sha256(), chartOut.relativePath());
      assertThat(workspace.findByRef(owner, originalRef)).contains(chartOut);
      assertThat(workspace.findByRef(other, originalRef)).isEmpty();
      assertThat(workspace.findByRef(owner, new OutputRef(other, chartOut.id(), 1, null, null)))
          .isEmpty();
      assertThat(
              workspace.findByRef(
                  owner, new OutputRef(task, chartOut.id(), 1, revisedChart.sha256(), null)))
          .isEmpty();
      assertThat(outputs.list(owner, task, 1)).containsExactly(revisedChart, scriptOut);

      var staleChart = chartOut.toBuilder().version(2).updatedAt(now.plusSeconds(3)).build();
      assertThatThrownBy(() -> outputs.upsert(owner, conv, task, 1, sandbox.id(), staleChart))
          .isInstanceOfSatisfying(
              com.donts.backend.common.error.BusinessException.class,
              error ->
                  assertThat(error.getCode())
                      .isEqualTo(com.donts.backend.common.error.ErrorCode.REVISION_CONFLICT));
      assertThat(outputs.findByPath(owner, task, 1, revisedChart.relativePath()))
          .contains(revisedChart);

      // 校验 V3 无触发器下由 ConversationReferenceRegistrar 维护产物引用短句柄与 CrossModuleAssetReferenceChecker 保护
      try (Connection check = source.getConnection();
          PreparedStatement refQuery =
              check.prepareStatement(
                  "SELECT short_handle FROM agent_conversation_references WHERE owner_id=? AND conversation_id=? AND ref_type='output' ORDER BY short_handle")) {
        refQuery.setString(1, owner);
        refQuery.setString(2, conv);
        List<String> handles = new ArrayList<>();
        try (ResultSet rs = refQuery.executeQuery()) {
          while (rs.next()) {
            handles.add(rs.getString(1));
          }
        }
        assertThat(handles).containsExactly("o1", "o2", "o3");
      }
      var refChecker =
          new CrossModuleAssetReferenceChecker(
              session.getMapper(CrossModuleAssetReferenceMapper.class));
      assertThat(refChecker.isReferenced(owner, asset1)).isTrue();
      assertThat(refChecker.isReferenced(owner, asset2)).isTrue();
      assertThat(refChecker.isReferenced(owner, asset3)).isTrue();
      assertThat(refChecker.isReferenced(owner, UUID.randomUUID().toString())).isFalse();

      var taskRow = taskMapper.task(owner, task);
      var outputEvent =
          SandboxEventView.builder()
              .kind(SandboxEventKind.WORKSPACE_OUTPUT)
              .output(chartOut)
              .build();
      events.append(
          taskRow,
          SandboxEventKind.WORKSPACE_OUTPUT,
          com.donts.backend.agent.application.conversation.dto.EventPayload.builder()
              .sandbox(outputEvent)
              .build());
      var cmdView =
          SandboxCommandView.builder()
              .callId("cmd-1")
              .state("succeeded")
              .command("python3 main.py")
              .exitCode(0)
              .durationMs(42L)
              .build();
      var cmdEvent =
          SandboxEventView.builder()
              .kind(SandboxEventKind.SANDBOX_COMMAND)
              .command(cmdView)
              .build();
      events.append(
          taskRow,
          SandboxEventKind.SANDBOX_COMMAND,
          com.donts.backend.agent.application.conversation.dto.EventPayload.builder()
              .sandbox(cmdEvent)
              .build());
      try (Connection check = source.getConnection();
          PreparedStatement query =
              check.prepareStatement(
                  "SELECT kind FROM agent_events WHERE task_id=? ORDER BY sequence ASC")) {
        query.setString(1, task);
        List<String> kinds = new ArrayList<>();
        try (ResultSet rs = query.executeQuery()) {
          while (rs.next()) {
            kinds.add(rs.getString(1));
          }
        }
        assertThat(kinds)
            .containsSubsequence("sandbox_state", "workspace_output", "sandbox_command");
      }
    }
  }
}
