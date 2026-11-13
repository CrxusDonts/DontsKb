package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.*;
import com.donts.backend.agent.infrastructure.model.*;
import com.donts.backend.agent.infrastructure.persistence.model.*;
import java.util.*;
import java.util.concurrent.*;
import org.apache.ibatis.session.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/rich_content_test_[a-f0-9]+")
class ModelSettingsPersistenceTest {
  static SqlSessionFactory sessions;
  static final String OWNER = "00000000-0000-4000-8000-000000000011";
  static final ModelSettingsProperties keys = new ModelSettingsProperties();

  @BeforeAll
  static void schema() throws Exception {
    DocumentCandidatePersistenceTest.schema();
    sessions = DocumentCandidatePersistenceTest.sessions;
    sessions.getConfiguration().addMapper(ModelSettingsMapper.class);
    try (var connection = DocumentCandidatePersistenceTest.source.getConnection();
        var statement = connection.createStatement()) {
      statement.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES('00000000-0000-4000-8000-000000000016','model-settings-concurrent','fixture-unused')");
    }
    keys.setMasterKeys(Map.of("v1", Base64.getEncoder().encodeToString(new byte[32])));
  }

  ModelSettings service(SqlSession session) {
    ModelDefaults defaults =
        () ->
            ModelSettingsView.builder()
                .revision(0)
                .baseUrl("")
                .modelName("")
                .source("deployment")
                .apiStyle("responses")
                .build();
    return new ModelSettings(
        new MybatisModelConfigurationStore(session.getMapper(ModelSettingsMapper.class)),
        new ModelCredentialCipher(keys),
        defaults);
  }

  static ModelSettingsCommand command(long revision, String key) {
    return ModelSettingsCommand.builder()
        .operationId(UUID.randomUUID().toString())
        .baseRevision(revision)
        .baseUrl("https://provider.example/v1")
        .modelName("responses-model")
        .enabled(true)
        .apiKey(key)
        .build();
  }

  @Test
  void immutableVersionsOperationReplayOwnerIsolationAndEncryptedRows() throws Exception {
    var command = command(0, "synthetic-private-settings-key");
    try (var session = sessions.openSession(false)) {
      var settings = service(session);
      var first = settings.save(OWNER, command);
      var pinned = settings.current(OWNER).orElseThrow();
      var second = settings.save(OWNER, command(1, null));
      assertThat(second.revision()).isEqualTo(2);
      assertThat(settings.save(OWNER, command)).isEqualTo(first);
      assertThat(settings.pinned(OWNER, pinned.id())).contains(pinned);
      assertThat(settings.pinned("00000000-0000-4000-8000-000000000099", pinned.id())).isEmpty();
      assertThat(settings.key(settings.current(OWNER).orElseThrow()))
          .isEqualTo("synthetic-private-settings-key");
      try (var statement = session.getConnection().createStatement();
          var found =
              statement.executeQuery(
                  "SELECT count(*) FROM agent_model_configuration_versions WHERE credential LIKE '%synthetic-private-settings-key%'")) {
        assertThat(found.next()).isTrue();
        assertThat(found.getInt(1)).isZero();
      }
      session.rollback();
    }
  }

  @Test
  void concurrentSameOperationCommitsOnlyOneVersionAndExactResult() throws Exception {
    var command = command(0, "synthetic-racing-key");
    var ready = new CountDownLatch(2);
    try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
      Callable<ModelSettingsView> call =
          () -> {
            ready.countDown();
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            try (var session = sessions.openSession(false)) {
              var result = service(session).save("00000000-0000-4000-8000-000000000016", command);
              session.commit();
              return result;
            }
          };
      var one = executor.submit(call);
      var two = executor.submit(call);
      assertThat(one.get(10, TimeUnit.SECONDS)).isEqualTo(two.get(10, TimeUnit.SECONDS));
    }
    try (var session = sessions.openSession()) {
      assertThat(service(session).get("00000000-0000-4000-8000-000000000016").revision())
          .isEqualTo(1);
    }
  }
}
