package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.infrastructure.model.*;
import com.donts.backend.agent.infrastructure.persistence.model.*;
import java.sql.Connection;
import java.util.*;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.*;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** 仅在本次显式专用空数据库验证初始 schema 的模型版本与选择持久化。 */
@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/rich_content_test_[a-f0-9]+")
class ModelProfilesPersistenceTest {
  static final String OWNER = "00000000-0000-4000-8000-000000000011";
  static final String OLD1 = "00000000-0000-4000-8000-000000000021";
  static final String OLD2 = "00000000-0000-4000-8000-000000000022";
  static DataSource source;
  static SqlSessionFactory sessions;
  static ModelCredentialCipher cipher;
  static String ciphertext;

  @BeforeAll
  static void initializeCurrentSchema() throws Exception {
    String url = Objects.requireNonNull(System.getenv("TEST_DATABASE_URL"));
    source =
        new DriverManagerDataSource(
            url,
            Objects.requireNonNull(System.getenv("TEST_DATABASE_USER")),
            Objects.requireNonNull(System.getenv("TEST_DATABASE_PASSWORD")));
    try (var c = source.getConnection();
        var q = c.createStatement();
        var r =
            q.executeQuery(
                "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")) {
      assertThat(r.next()).isTrue();
      assertThat(r.getInt(1)).isZero();
    }
    Flyway.configure()
        .dataSource(source)
        .cleanDisabled(true)
        .locations("classpath:db/migration")
        .load()
        .migrate();
    var properties = new ModelSettingsProperties();
    properties.setMasterKeys(Map.of("v1", Base64.getEncoder().encodeToString(new byte[32])));
    cipher = new ModelCredentialCipher(properties);
    ciphertext = cipher.encrypt(OWNER, OLD2, "synthetic-old-key");
    try (Connection c = source.getConnection();
        var q = c.createStatement()) {
      c.setAutoCommit(false);
      q.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES ('"
              + OWNER
              + "','profile-persistence','fixture-unused')");
      q.execute(
          "INSERT INTO agent_model_providers(id,owner_id,name,current_version_id,revision,archived) VALUES('"
              + OLD2
              + "','"
              + OWNER
              + "','Versioned profile','"
              + OLD2
              + "',2,false)");
      try (var insert =
          c.prepareStatement(
              "INSERT INTO agent_model_provider_versions(id,owner_id,provider_id,api_style,base_url,credential,credential_binding,use_proxy) VALUES(?,?,?,'responses','https://old.example/v1',?,?,false)")) {
        for (int i = 1; i <= 2; i++) {
          String id = i == 1 ? OLD1 : OLD2;
          insert.setString(1, id);
          insert.setString(2, OWNER);
          insert.setString(3, OLD2);
          insert.setString(
              4, i == 2 ? ciphertext : cipher.encrypt(OWNER, OLD1, "synthetic-first-key"));
          insert.setString(5, id);
          insert.executeUpdate();
        }
      }
      try (var insert =
          c.prepareStatement(
              "INSERT INTO agent_model_configuration_versions(id,owner_id,revision,model_name,enabled,reasoning_summary,provider_version_id) VALUES(?,?,?,'old-model',true,false,?)")) {
        for (int i = 1; i <= 2; i++) {
          String id = i == 1 ? OLD1 : OLD2;
          insert.setString(1, id);
          insert.setString(2, OWNER);
          insert.setInt(3, i);
          insert.setString(4, id);
          insert.executeUpdate();
        }
      }
      q.execute(
          "INSERT INTO agent_model_profiles(id,owner_id,revision,name,current_version_id,archived,provider_id) VALUES('"
              + OLD2
              + "','"
              + OWNER
              + "',2,'Versioned profile','"
              + OLD2
              + "',false,'"
              + OLD2
              + "')");
      for (int revision = 1; revision <= 2; revision++) {
        String version = revision == 1 ? OLD1 : OLD2;
        try (var insert =
            c.prepareStatement(
                "INSERT INTO agent_model_profile_versions(profile_id,owner_id,version_id,profile_revision,options,supported_efforts) VALUES(?,?,?,?,?::jsonb,'[]'::jsonb)")) {
          insert.setString(1, OLD2);
          insert.setString(2, OWNER);
          insert.setString(3, version);
          insert.setInt(4, revision);
          insert.setString(
              5,
              "{\"maxOutputTokens\":16384,\"requestTimeoutSeconds\":180,\"outputCapSource\":\"explicit\"}");
          insert.executeUpdate();
        }
      }
      q.execute(
          "INSERT INTO agent_account_settings(owner_id,setting_type,value,revision) VALUES('"
              + OWNER
              + "','model_catalog',jsonb_build_object('defaultSource','personal','defaultProfileId','"
              + OLD2
              + "'),0)");
      q.execute(
          "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES ('"
              + OWNER
              + "','model_profile','','00000000-0000-4000-8000-000000000030', '{\"requestHash\":\"old\",\"result\":{\"id\":\"00000000-0000-4000-8000-000000000022\",\"revision\":2,\"configurationVersionId\":\"00000000-0000-4000-8000-000000000022\",\"name\":\"old\",\"providerId\":\"00000000-0000-4000-8000-000000000022\",\"modelName\":\"old\",\"enabled\":true,\"archived\":false,\"reasoningSummary\":false},\"defaultResult\":null}'::jsonb)");
      q.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES('00000000-0000-4000-8000-000000000088','unset-model-owner','fixture-unused')");
      q.execute(
          "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES('00000000-0000-4000-8000-000000000089','00000000-0000-4000-8000-000000000088','00000000-0000-4000-8000-000000000090','Explicit choice')");
      q.execute(
          "INSERT INTO agent_conversation_model_selections(conversation_id,owner_id,revision,selection) VALUES('00000000-0000-4000-8000-000000000089','00000000-0000-4000-8000-000000000088',1,'null'::jsonb)");
      q.execute(
          "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES('00000000-0000-4000-8000-000000000088','conversation_model','00000000-0000-4000-8000-000000000089','00000000-0000-4000-8000-000000000091','{\"retainedHistory\":true}'::jsonb)");
      c.commit();
    }
    var configuration =
        new Configuration(
            new Environment("profile-isolated", new JdbcTransactionFactory(), source));
    configuration.setMapUnderscoreToCamelCase(true);
    configuration.setArgNameBasedConstructorAutoMapping(true);
    configuration.addMapper(ModelProfileMapper.class);
    configuration.addMapper(TaskModelSelectionMapper.class);
    sessions = new SqlSessionFactoryBuilder().build(configuration);
  }

  @Test
  void newCatalogHasNoDeploymentDefaultAndRequiresExplicitPersonalSelection() throws Exception {
    try (var session = sessions.openSession(false)) {
      var store = new MybatisModelProfileStore(session.getMapper(ModelProfileMapper.class));
      String unselectedOwner = "00000000-0000-4000-8000-000000000088";
      var head = store.head(unselectedOwner);
      assertThat(head.source()).isNull();
      assertThat(head.profileId()).isNull();
      assertThat(store.lock(unselectedOwner)).isZero();
      assertThat(store.head(unselectedOwner)).isEqualTo(new ModelCatalogHead(null, null));
      assertThat(
              new ModelProfiles(store, cipher, new ModelDefaults() {}, null)
                  .defaultSelection(unselectedOwner))
          .isEmpty();
      assertThat(store.head(OWNER)).isEqualTo(new ModelCatalogHead("personal", OLD2));
      assertThat(
              store
                  .operation(OWNER, "00000000-0000-4000-8000-000000000030")
                  .orElseThrow()
                  .result()
                  .providerId())
          .isEqualTo(OLD2);
      assertThat(store.configuration(OWNER, OLD1)).isPresent();
      assertThat(store.configuration(OWNER, OLD2)).isPresent();
      String conversation = "00000000-0000-4000-8000-000000000089";
      var choices =
          new MybatisTaskModelSelectionStore(session.getMapper(TaskModelSelectionMapper.class));
      var unset = choices.current(unselectedOwner, conversation).orElseThrow();
      assertThat(unset.revision()).isEqualTo(1);
      assertThat(unset.selection()).isNull();
      var profiles = new ModelProfiles(store, cipher, new ModelDefaults() {}, null);
      String providerId = UUID.randomUUID().toString();
      store.insertProvider(
          ModelProviderRecord.builder()
              .id(providerId)
              .ownerId(unselectedOwner)
              .name("Provider")
              .apiStyle("responses")
              .baseUrl("https://provider.example/v1")
              .credential(cipher.encrypt(unselectedOwner, providerId, "synthetic"))
              .credentialBinding(providerId)
              .currentVersionId(providerId)
              .revision(1)
              .build());
      var personal =
          profiles.create(
              unselectedOwner,
              ModelProfileCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(0L)
                  .name("Explicit personal model")
                  .providerId(providerId)
                  .modelName("personal")
                  .enabled(true)
                  .build());
      var selected =
          new ModelSelection(
              "personal",
              personal.id(),
              personal.configurationVersionId(),
              personal.revision(),
              profiles.list(unselectedOwner, null, 1).revision());
      assertThat(profiles.defaultSelection(unselectedOwner)).isEmpty();
      long catalogRevision = profiles.list(unselectedOwner, null, 1).revision();
      var defaultCommand =
          new ModelDefaultCommand(UUID.randomUUID().toString(), catalogRevision, selected);
      assertThat(profiles.selectDefault(unselectedOwner, defaultCommand))
          .isEqualTo(new ModelCatalogHead("personal", personal.id()));
      assertThat(profiles.selectDefault(unselectedOwner, defaultCommand))
          .isEqualTo(new ModelCatalogHead("personal", personal.id()));
      var confirmed = profiles.defaultSelection(unselectedOwner).orElseThrow();
      assertThat(confirmed.profileId()).isEqualTo(personal.id());
      assertThat(choices.current(unselectedOwner, conversation).orElseThrow()).isEqualTo(unset);
      var selections =
          new TaskModelSelections(
              choices,
              profiles,
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.task.port.TaskBudgetStore.class),
              org.mockito.Mockito.mock(
                  com.donts.backend.agent.application.execution.port.ExecutionHistoryStore.class),
              org.mockito.Mockito.mock(com.donts.backend.identity.api.ExecutionIdentity.class));
      var result =
          selections.change(
              unselectedOwner,
              conversation,
              new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, confirmed));
      assertThat(result.revision()).isEqualTo(2);
      assertThat(choices.current(unselectedOwner, conversation).orElseThrow().selection())
          .isEqualTo(confirmed);
      try (var q = session.getConnection().createStatement();
          var history =
              q.executeQuery(
                  "SELECT receipt::text FROM agent_idempotency_operations WHERE scope='conversation_model' AND scope_key='00000000-0000-4000-8000-000000000089' AND operation_id='00000000-0000-4000-8000-000000000091'")) {
        assertThat(history.next()).isTrue();
        assertThat(history.getString(1)).contains("retainedHistory");
      }
      session.rollback();
    }
  }

  @Test
  void retainsVersionCiphertextAadAndKeepsProfilesIndependent() throws Exception {
    try (var session = sessions.openSession(false)) {
      var connection = session.getConnection();
      try (var q = connection.createStatement();
          var r =
              q.executeQuery(
                  "SELECT count(*) FROM agent_model_profile_versions WHERE profile_id='"
                      + OLD2
                      + "'")) {
        assertThat(r.next()).isTrue();
        assertThat(r.getInt(1)).isEqualTo(2);
      }
      var profilesStore = new MybatisModelProfileStore(session.getMapper(ModelProfileMapper.class));
      ModelDefaults defaults = new ModelDefaults() {};
      var profiles = new ModelProfiles(profilesStore, cipher, defaults, null);
      var first = profilesStore.configuration(OWNER, OLD1).orElseThrow();
      assertThat(cipher.decrypt(OWNER, OLD1, first.credential())).isEqualTo("synthetic-first-key");
      var retained = profilesStore.configuration(OWNER, OLD2).orElseThrow();
      assertThat(retained.credential()).isEqualTo(ciphertext);
      assertThat(cipher.decrypt(OWNER, OLD2, retained.credential())).isEqualTo("synthetic-old-key");
      assertThatThrownBy(() -> cipher.decrypt(OWNER, OLD1, retained.credential()))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      var create =
          ModelProfileCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(0L)
              .name("B")
              .providerId(OLD2)
              .modelName("model-b")
              .enabled(true)
              .build();
      var b = profiles.create(OWNER, create);
      assertThat(profiles.create(OWNER, create)).isEqualTo(b);
      var changed =
          profiles.update(
              OWNER,
              b.id(),
              create.toBuilder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(1L)
                  .name("B2")
                  .build());
      assertThat(changed.id()).isEqualTo(b.id());
      assertThat(changed.configurationVersionId()).isNotEqualTo(b.configurationVersionId());
      assertThat(
              cipher.decrypt(
                  OWNER,
                  OLD2,
                  profilesStore
                      .configuration(OWNER, changed.configurationVersionId())
                      .orElseThrow()
                      .credential()))
          .isEqualTo("synthetic-old-key");
      var oldProfile = profilesStore.find(OWNER, OLD2).orElseThrow();
      var updatedOld =
          profiles.update(
              OWNER,
              OLD2,
              create.toBuilder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(oldProfile.revision())
                  .name("Retained profile")
                  .build());
      assertThat(updatedOld.configurationVersionId()).isNotEqualTo(OLD2);
      assertThat(oldProfile.options().outputCapSource()).isEqualTo("explicit");
      for (String dropped :
          List.of("configured_models", "model_connections", "agent_model_settings")) {
        try (var q = connection.createStatement();
            var r = q.executeQuery("SELECT to_regclass('public." + dropped + "')")) {
          assertThat(r.next()).isTrue();
          assertThat(r.getString(1)).isNull();
        }
      }
      assertThat(profilesStore.find(OWNER, b.id()).orElseThrow().name()).isEqualTo("B2");
      try (var q = connection.createStatement();
          var r =
              q.executeQuery(
                  "SELECT value->>'defaultProfileId' FROM agent_account_settings WHERE owner_id='"
                      + OWNER
                      + "' AND setting_type='model_catalog'")) {
        assertThat(r.next()).isTrue();
        assertThat(r.getString(1)).isEqualTo(OLD2);
      }
      session.rollback();
    }
  }

  @Test
  void providerRotationSharesOneVersionAndKeepsOldSnapshotsDecryptable() throws Exception {
    try (var session = sessions.openSession(false)) {
      var store = new MybatisModelProfileStore(session.getMapper(ModelProfileMapper.class));
      var identity =
          org.mockito.Mockito.mock(com.donts.backend.identity.api.ExecutionIdentity.class);
      var reference =
          new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(OWNER, "test");
      org.mockito.Mockito.when(identity.isActive(reference)).thenReturn(true);
      var providers = new ModelProviders(store, cipher, new ModelDefaults() {}, identity);
      var profiles = new ModelProfiles(store, cipher, new ModelDefaults() {}, null);
      var create =
          ModelProviderCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(0L)
              .name("Shared")
              .apiStyle("responses")
              .baseUrl("https://shared.example/v1")
              .apiKey("old-synthetic")
              .useProxy(false)
              .build();
      var provider = providers.create(reference, create);
      assertThat(providers.create(reference, create)).isEqualTo(provider);
      var command =
          ModelProfileCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(0L)
              .providerId(provider.id())
              .name("First")
              .modelName("model-a")
              .enabled(true)
              .build();
      var first = profiles.create(OWNER, command);
      var second =
          profiles.create(
              OWNER,
              command.toBuilder().operationId(UUID.randomUUID().toString()).name("Second").build());
      var old = store.configuration(OWNER, first.configurationVersionId()).orElseThrow();
      var rename =
          ModelProviderCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(1L)
              .name("Renamed")
              .apiStyle("responses")
              .baseUrl("https://shared.example/v1")
              .useProxy(false)
              .build();
      var renamed = providers.update(reference, provider.id(), rename);
      assertThat(renamed.revision()).isEqualTo(2);
      assertThat(store.find(OWNER, first.id()).orElseThrow())
          .usingRecursiveComparison()
          .ignoringFields("supportedEffortsSource")
          .isEqualTo(first);
      assertThat(store.find(OWNER, second.id()).orElseThrow())
          .usingRecursiveComparison()
          .ignoringFields("supportedEffortsSource")
          .isEqualTo(second);

      assertThat(
              store
                  .configuration(OWNER, second.configurationVersionId())
                  .orElseThrow()
                  .providerVersionId())
          .isEqualTo(old.providerVersionId());
      var bad =
          ModelProviderCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(renamed.revision())
              .name("Shared")
              .apiStyle("gemini")
              .baseUrl("https://other.example")
              .useProxy(true)
              .build();
      assertThatThrownBy(() -> providers.update(reference, provider.id(), bad))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      var update =
          ModelProviderCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(renamed.revision())
              .name("Shared")
              .apiStyle("gemini")
              .baseUrl("https://other.example")
              .apiKey("new-synthetic")
              .useProxy(true)
              .build();
      providers.update(reference, provider.id(), update);
      var updatedFirst = store.find(OWNER, first.id()).orElseThrow();
      var updatedSecond = store.find(OWNER, second.id()).orElseThrow();
      assertThat(updatedFirst.revision()).isEqualTo(first.revision() + 1);
      var latest = store.configuration(OWNER, updatedFirst.configurationVersionId()).orElseThrow();
      assertThat(
              store
                  .configuration(OWNER, updatedSecond.configurationVersionId())
                  .orElseThrow()
                  .providerVersionId())
          .isEqualTo(latest.providerVersionId());
      assertThat(latest.apiStyle()).isEqualTo("gemini");
      assertThat(latest.useProxy()).isTrue();
      assertThat(new ModelVersions(store, cipher).key(old)).isEqualTo("old-synthetic");
      assertThat(new ModelVersions(store, cipher).key(latest)).isEqualTo("new-synthetic");
      var archive =
          new ModelArchiveCommand(UUID.randomUUID().toString(), 3L, store.lock(OWNER), null);
      assertThatThrownBy(() -> providers.archive(reference, provider.id(), archive))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      session.rollback();
    }
  }

  @Test
  void rejectsCrossOwnerProviderAndIncompatibleGeminiOptions() throws Exception {
    try (var session = sessions.openSession(false)) {
      var store = new MybatisModelProfileStore(session.getMapper(ModelProfileMapper.class));
      var identity =
          org.mockito.Mockito.mock(com.donts.backend.identity.api.ExecutionIdentity.class);
      var reference =
          new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(OWNER, "test");
      org.mockito.Mockito.when(identity.isActive(reference)).thenReturn(true);
      var providers = new ModelProviders(store, cipher, new ModelDefaults() {}, identity);
      var profiles = new ModelProfiles(store, cipher, new ModelDefaults() {}, null);
      var provider =
          providers.create(
              reference,
              ModelProviderCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .name("Options")
                  .apiStyle("responses")
                  .baseUrl("https://example.test/v1")
                  .apiKey("synthetic")
                  .useProxy(false)
                  .build());
      var command =
          ModelProfileCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(0L)
              .providerId(provider.id())
              .name("Model")
              .modelName("model-a")
              .enabled(true)
              .reasoningSummary(true)
              .build();
      assertThatThrownBy(() -> profiles.create("00000000-0000-4000-8000-000000000088", command))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      profiles.create(OWNER, command);
      var incompatible =
          ModelProviderCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(1L)
              .name("Options")
              .apiStyle("gemini")
              .baseUrl("https://example.test")
              .apiKey("new-synthetic")
              .useProxy(false)
              .build();
      assertThatThrownBy(() -> providers.update(reference, provider.id(), incompatible))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(store.provider(OWNER, provider.id()).orElseThrow().apiStyle())
          .isEqualTo("responses");
      session.rollback();
    }
  }

  @Test
  void conversationSelectionAndReplaySurviveSessionReopen() throws Exception {
    String conversation = "00000000-0000-4000-8000-000000000055";
    String operation = "00000000-0000-4000-8000-000000000056";
    var choice = new ModelSelection("personal", OLD2, OLD2, 2L, 0);
    try (var session = sessions.openSession(false)) {
      try (var statement = session.getConnection().createStatement()) {
        statement.execute(
            "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES('"
                + conversation
                + "','"
                + OWNER
                + "','"
                + operation
                + "','fixture')");
      }
      var store =
          new MybatisTaskModelSelectionStore(session.getMapper(TaskModelSelectionMapper.class));
      assertThat(store.lock(OWNER, conversation)).isTrue();
      var value = new ConversationModelSelection(1, choice);
      store.save(OWNER, conversation, value);
      store.record(OWNER, conversation, operation, new ModelSelectionReceipt("fingerprint", value));
      store.rememberPrivateContext(OWNER, conversation, "reasoning", "opaque-hash", "source-a");
      session.commit();
    }
    try (var session = sessions.openSession(false)) {
      var store =
          new MybatisTaskModelSelectionStore(session.getMapper(TaskModelSelectionMapper.class));
      assertThat(store.current(OWNER, conversation))
          .contains(new ConversationModelSelection(1, choice));
      assertThat(
              store.hasPrivateContext(OWNER, conversation, "reasoning", "opaque-hash", "source-a"))
          .isTrue();
      assertThat(
              store.hasPrivateContext(OWNER, conversation, "reasoning", "opaque-hash", "source-b"))
          .isFalse();
      assertThat(store.operation(OWNER, conversation, operation))
          .get()
          .extracting(ModelSelectionReceipt::fingerprint)
          .isEqualTo("fingerprint");
      assertThat(store.current("00000000-0000-4000-8000-000000000099", conversation)).isEmpty();
      session.rollback();
    }
  }

  @Test
  void missingPersistedSelectionCannotResumeOldModel() throws Exception {
    String conversation = "00000000-0000-4000-8000-000000000077";
    try (var session = sessions.openSession(false)) {
      try (var statement = session.getConnection().createStatement()) {
        statement.execute(
            "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES('"
                + conversation
                + "','"
                + OWNER
                + "','00000000-0000-4000-8000-000000000078','fixture')");
      }
      var store =
          new MybatisTaskModelSelectionStore(session.getMapper(TaskModelSelectionMapper.class));
      var profiles =
          new ModelProfiles(
              new MybatisModelProfileStore(session.getMapper(ModelProfileMapper.class)),
              cipher,
              new ModelDefaults() {},
              null);
      var budgets =
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.task.port.TaskBudgetStore.class);
      var history =
          org.mockito.Mockito.mock(
              com.donts.backend.agent.application.execution.port.ExecutionHistoryStore.class);
      var identity =
          org.mockito.Mockito.mock(com.donts.backend.identity.api.ExecutionIdentity.class);
      org.mockito.Mockito.when(identity.isActive(org.mockito.ArgumentMatchers.any()))
          .thenReturn(true);
      var selections = new TaskModelSelections(store, profiles, budgets, history, identity);
      assertThatThrownBy(() -> selections.existingBinding(OWNER, conversation))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(store.current(OWNER, conversation)).isEmpty();
      session.rollback();
    }
  }
}
