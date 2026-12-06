package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelProviderCommand;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelectionCommand;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.infrastructure.model.ModelCredentialCipher;
import com.donts.backend.agent.infrastructure.model.ModelSettingsProperties;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.MybatisConversationStore;
import com.donts.backend.agent.infrastructure.persistence.model.ModelProfileMapper;
import com.donts.backend.agent.infrastructure.persistence.model.MybatisModelProfileStore;
import com.donts.backend.agent.infrastructure.persistence.model.MybatisTaskModelSelectionStore;
import com.donts.backend.agent.infrastructure.persistence.model.TaskModelSelectionMapper;
import com.donts.backend.agent.infrastructure.persistence.task.MybatisTaskBudgetStore;
import com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskStreamMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** 专用 Testcontainers PostgreSQL 实测 V30 迁移、会话级思考强度全链路与 Prompt 缓存命中率聚合 SQL。 */
@Testcontainers
class ConversationReasoningEffortAndCacheIT {
  private static final String OWNER = "00000000-0000-4000-8000-000000000101";
  private static final SessionReference SESSION = new SessionReference(OWNER, "digest-it-1");

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  static DriverManagerDataSource dataSource;
  static SqlSessionFactory sessionFactory;
  static ModelCredentialCipher cipher;

  @BeforeAll
  static void setUpSchema() throws Exception {
    dataSource =
        new DriverManagerDataSource(
            POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
    Flyway flyway =
        Flyway.configure()
            .dataSource(dataSource)
            .cleanDisabled(true)
            .locations("classpath:db/migration")
            .load();
    flyway.migrate();
    flyway.validate();

    ModelSettingsProperties props = new ModelSettingsProperties();
    props.setMasterKeys(Map.of("v1", Base64.getEncoder().encodeToString(new byte[32])));
    cipher = new ModelCredentialCipher(props);

    try (Connection conn = dataSource.getConnection();
        var stmt = conn.createStatement()) {
      stmt.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES('"
              + OWNER
              + "','effort-cache-it','unused')");
    }

    Configuration config =
        new Configuration(new Environment("effort-it", new JdbcTransactionFactory(), dataSource));
    config.setMapUnderscoreToCamelCase(true);
    config.setArgNameBasedConstructorAutoMapping(true);
    config.addMapper(ModelProfileMapper.class);
    config.addMapper(TaskModelSelectionMapper.class);
    config.addMapper(ConversationMapper.class);
    config.addMapper(TaskBudgetMapper.class);
    config.addMapper(TaskMapper.class);
    config.addMapper(TaskStreamMapper.class);
    sessionFactory = new SqlSessionFactoryBuilder().build(config);
  }

  @Test
  void v30MigrationConstraintsAndPartialIndexAreEnforcedInPostgres() throws Exception {
    try (Connection conn = dataSource.getConnection()) {
      // 1. 验证部分覆盖索引已创建。
      try (PreparedStatement ps =
              conn.prepareStatement(
                  "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='idx_agent_model_reservations_task_settled_tokens'");
          ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).contains("INCLUDE (input_tokens, cached_tokens)");
      }

      // 2. 非法 reasoning_effort / initial_reasoning_effort / event kind 被数据库 CHECK 拒绝。
      String convId = UUID.randomUUID().toString();
      assertThatThrownBy(
              () -> {
                try (var stmt = conn.createStatement()) {
                  stmt.execute(
                      "INSERT INTO agent_conversations(id,owner_id,operation_id,title,reasoning_effort)"
                          + " VALUES('"
                          + convId
                          + "','"
                          + OWNER
                          + "','"
                          + UUID.randomUUID()
                          + "','bad','ultra')");
                }
              })
          .isInstanceOf(SQLException.class);

      assertThatThrownBy(
              () -> {
                try (var stmt = conn.createStatement()) {
                  stmt.execute(
                      "INSERT INTO agent_conversations(id,owner_id,operation_id,title,initial_reasoning_effort)"
                          + " VALUES('"
                          + convId
                          + "','"
                          + OWNER
                          + "','"
                          + UUID.randomUUID()
                          + "','bad','turbo')");
                }
              })
          .isInstanceOf(SQLException.class);

      // 3. 合法 reasoning_effort_changed 事件类型被 CHECK 接受。
      try (var stmt = conn.createStatement()) {
        stmt.execute(
            "INSERT INTO agent_conversations(id,owner_id,operation_id,title,reasoning_effort,initial_reasoning_effort)"
                + " VALUES('"
                + convId
                + "','"
                + OWNER
                + "','"
                + UUID.randomUUID()
                + "','ok','xhigh','xhigh')");
        stmt.execute(
            "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload)"
                + " VALUES('"
                + UUID.randomUUID()
                + "','"
                + convId
                + "',NULL,1,'reasoning_effort_changed','{\"reasoningEffort\":\"high\"}'::jsonb)");
      }
    }
  }

  @Test
  void endToEndReasoningEffortLifecycleForkSwitchAndPromptCacheSqlAggregation() throws Exception {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.capture()).thenReturn(SESSION);
    when(identity.isActive(any())).thenReturn(true);

    try (SqlSession sqlSession = sessionFactory.openSession(false)) {
      ModelProfileMapper profileMapper = sqlSession.getMapper(ModelProfileMapper.class);
      TaskModelSelectionMapper selectionMapper =
          sqlSession.getMapper(TaskModelSelectionMapper.class);
      ConversationMapper conversationMapper = sqlSession.getMapper(ConversationMapper.class);
      TaskBudgetMapper budgetMapper = sqlSession.getMapper(TaskBudgetMapper.class);
      TaskMapper taskMapper = sqlSession.getMapper(TaskMapper.class);
      TaskStreamMapper streamMapper = sqlSession.getMapper(TaskStreamMapper.class);

      var profileStore = new MybatisModelProfileStore(profileMapper);
      var defaults = new ModelDefaults() {};
      var providers = new ModelProviders(profileStore, cipher, defaults, identity);
      var profiles = new ModelProfiles(profileStore, cipher, defaults, providerOf(identity));
      var events =
          new ConversationEvents(
              conversationMapper,
              taskMapper,
              new com.donts.backend.agent.infrastructure.events.EventSignal(),
              null,
              null);
      var selectionStore = new MybatisTaskModelSelectionStore(selectionMapper, providerOf(events));
      TaskBudgetStore mockBudgets = mock(TaskBudgetStore.class);
      when(mockBudgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(60_000L, 10));
      var selections =
          new TaskModelSelections(
              selectionStore, profiles, mockBudgets, mock(ExecutionHistoryStore.class), identity);
      var conversationStore =
          new MybatisConversationStore(
              conversationMapper,
              taskMapper,
              streamMapper,
              events,
              providerOf((SessionModelAdmission) selections),
              null,
              null,
              null);
      var budgetStore =
          new MybatisTaskBudgetStore(
              budgetMapper, taskMapper, streamMapper, null, null, events, null, null, null);
      var agentService =
          new AgentService(
              identity,
              conversationStore,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              selections,
              null,
              providerOf((TaskBudgetStore) budgetStore));

      // 1. 创建 OpenAI (responses) 与 Gemini (gemini) 服务商及模型配置，核验自动推断与 Gemini 思考解锁。
      var openaiProvider =
          providers.create(
              SESSION,
              new ModelProviderCommand(
                  UUID.randomUUID().toString(),
                  0L,
                  "OpenAI",
                  "responses",
                  "https://api.openai.example/v1",
                  "sk-test-openai",
                  false));
      var geminiProvider =
          providers.create(
              SESSION,
              new ModelProviderCommand(
                  UUID.randomUUID().toString(),
                  0L,
                  "Google Gemini",
                  "gemini",
                  "https://generativelanguage.googleapis.com",
                  "gm-test-key",
                  false));

      ModelProfileView gpt54 =
          profiles.create(
              OWNER,
              ModelProfileCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(0L)
                  .name("GPT-5.4")
                  .providerId(openaiProvider.id())
                  .modelName("gpt-5.4")
                  .enabled(true)
                  .reasoningSummary(true)
                  .reasoningEffort("medium")
                  .supportedEfforts(Set.of())
                  .build());
      assertThat(gpt54.effectiveSupportedEfforts())
          .containsExactly("low", "medium", "high", "xhigh");
      assertThat(gpt54.supportedEffortsSource()).isEqualTo("inferred");

      ModelProfileView gemini31 =
          profiles.create(
              OWNER,
              ModelProfileCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(0L)
                  .name("Gemini 3.1 Pro")
                  .providerId(geminiProvider.id())
                  .modelName("gemini-3.1-pro-preview")
                  .enabled(true)
                  .reasoningSummary(true)
                  .reasoningEffort("high")
                  .supportedEfforts(Set.of())
                  .build());
      assertThat(gemini31.effectiveSupportedEfforts()).containsExactly("low", "medium", "high");
      assertThat(gemini31.supportedEffortsSource()).isEqualTo("inferred");

      // list 通过 pv_provider.api_style 联表补齐派生字段。
      var catalog = profiles.list(OWNER, null, 20);
      assertThat(catalog.items())
          .anySatisfy(
              p -> {
                assertThat(p.id()).isEqualTo(gemini31.id());
                assertThat(p.effectiveSupportedEfforts()).containsExactly("low", "medium", "high");
                assertThat(p.supportedEffortsSource()).isEqualTo("inferred");
              });

      // 2. 创建带 initialReasoningEffort="xhigh" 的会话，并验证幂等重放不受后续切换影响。
      ModelSelection gpt54Selection =
          new ModelSelection(
              "personal",
              gpt54.id(),
              gpt54.configurationVersionId(),
              gpt54.revision(),
              catalog.revision());
      ModelSelection gemini31Selection =
          new ModelSelection(
              "personal",
              gemini31.id(),
              gemini31.configurationVersionId(),
              gemini31.revision(),
              catalog.revision());

      String createOpId = UUID.randomUUID().toString();
      ConversationView conv = agentService.create(createOpId, gpt54Selection, null, "xhigh");
      assertThat(conv.reasoningEffort()).isEqualTo("xhigh");
      assertThat(selections.initialOptions(OWNER, conv.id()).reasoningEffort()).isEqualTo("xhigh");

      // 切换思考强度为 low，随后重放原创建请求（initialReasoningEffort="xhigh"）仍应幂等通过而不误报 409。
      ConversationView switchedLow = agentService.updateReasoningEffort(conv.id(), "low");
      assertThat(switchedLow.reasoningEffort()).isEqualTo("low");
      assertThat(agentService.create(createOpId, gpt54Selection, null, "xhigh").id())
          .isEqualTo(conv.id());
      assertThatThrownBy(() -> agentService.create(createOpId, gpt54Selection, null, "medium"))
          .isInstanceOfSatisfying(
              BusinessException.class,
              e -> assertThat(e.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));

      // 3. 分支继承源会话的 reasoning_effort。
      ConversationView setBackXhigh = agentService.updateReasoningEffort(conv.id(), "xhigh");
      assertThat(setBackXhigh.reasoningEffort()).isEqualTo("xhigh");
      var msg =
          conversationStore.appendMessage(
              ConversationMessageCommand.builder()
                  .ownerId(OWNER)
                  .conversationId(conv.id())
                  .operationId(UUID.randomUUID().toString())
                  .role(ConversationMessageRole.USER)
                  .kind(ConversationMessageKind.USER_INPUT)
                  .content("第一条消息")
                  .build());
      ConversationView forked =
          conversationStore.forkConversation(
              SESSION,
              conv.id(),
              UUID.randomUUID().toString(),
              new ForkAnchor("message", msg.id(), null));
      assertThat(forked.reasoningEffort()).isEqualTo("xhigh");

      // 4. 切换至不支持 xhigh 的 Gemini 3.1 Pro：同事务自动清零为 NULL 并追加 reasoning_effort_changed 事件。
      long seqBeforeSwitch = conversationStore.currentSequence(OWNER, conv.id());
      selections.change(
          OWNER,
          conv.id(),
          new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, gemini31Selection));
      assertThat(conversationStore.reasoningEffort(OWNER, conv.id())).isNull();
      List<AgentEventView> afterSwitch =
          conversationStore.events(OWNER, conv.id(), seqBeforeSwitch);
      assertThat(afterSwitch)
          .singleElement()
          .satisfies(
              ev -> {
                assertThat(ev.kind())
                    .isEqualTo(ConversationEventKind.REASONING_EFFORT_CHANGED.getCode());
                assertThat(ev.payload().reasoningEffort()).isNull();
              });
      // 清零后派发选项自动回落到 Gemini 3.1 Pro 的模型默认档位 high。
      assertThat(selections.initialOptions(OWNER, conv.id()).reasoningEffort()).isEqualTo("high");

      // 5. 实测 TaskBudgetMapper.promptCacheUsage SQL：无已结算行返回 null；存在未结算行（settled=false）时仍精确聚合已结算行。
      assertThat(budgetStore.promptCacheUsage(OWNER, conv.id())).isNull();

      String taskId = UUID.randomUUID().toString();
      String runId = UUID.randomUUID().toString();
      String req1 = UUID.randomUUID().toString();
      String req2 = UUID.randomUUID().toString();
      String reqUnsettled = UUID.randomUUID().toString();
      String reqZeroInput = UUID.randomUUID().toString();
      try (var stmt = sqlSession.getConnection().createStatement()) {
        stmt.execute(
            "INSERT INTO agent_tasks(id,owner_id,conversation_id,operation_id,session_digest,original_goal,goal,goal_revision,status,model_id,model_version)"
                + " VALUES('"
                + taskId
                + "','"
                + OWNER
                + "','"
                + conv.id()
                + "','"
                + UUID.randomUUID()
                + "','digest-it-1','分析','分析',1,'running','"
                + gemini31.id()
                + "','"
                + gemini31.configurationVersionId()
                + "')");
        stmt.execute(
            "INSERT INTO agent_runs(id,task_id,budget_epoch,fencing,status,lease_until)"
                + " VALUES('"
                + runId
                + "','"
                + taskId
                + "',1,1,'running',now() + interval '5 minutes')");
        // 绑定顺序：req1 较早，req2 较晚。
        stmt.execute(
            "INSERT INTO agent_model_request_bindings(request_id,owner_id,task_id,run_id,selection_revision,binding,created_at)"
                + " VALUES('"
                + req1
                + "','"
                + OWNER
                + "','"
                + taskId
                + "','"
                + runId
                + "',2,'{}'::jsonb,now() - interval '20 seconds'),"
                + "('"
                + req2
                + "','"
                + OWNER
                + "','"
                + taskId
                + "','"
                + runId
                + "',2,'{}'::jsonb,now() - interval '5 seconds')");
        // req1: settled, 10000 in / 6000 cached
        // req2: settled, 20000 in / 15000 cached (latest)
        // reqUnsettled: settled=false (in-flight attempt!)
        // reqZeroInput: settled=true, input_tokens=0 (must be ignored!)
        stmt.execute(
            "INSERT INTO agent_model_reservations(operation_id,owner_id,task_id,run_id,budget_epoch,reserved_output,charged_output,input_tokens,cached_tokens,settled)"
                + " VALUES('"
                + req1
                + "','"
                + OWNER
                + "','"
                + taskId
                + "','"
                + runId
                + "',1,1024,200,10000,6000,true),"
                + "('"
                + req2
                + "','"
                + OWNER
                + "','"
                + taskId
                + "','"
                + runId
                + "',1,1024,300,20000,15000,true),"
                + "('"
                + reqUnsettled
                + "','"
                + OWNER
                + "','"
                + taskId
                + "','"
                + runId
                + "',1,1024,1024,NULL,NULL,false),"
                + "('"
                + reqZeroInput
                + "','"
                + OWNER
                + "','"
                + taskId
                + "','"
                + runId
                + "',1,1024,10,0,0,true)");
      }

      ConversationPromptCacheUsage aggregated = budgetStore.promptCacheUsage(OWNER, conv.id());
      assertThat(aggregated).isNotNull();
      assertThat(aggregated.settledRequests()).isEqualTo(2);
      assertThat(aggregated.inputTokens()).isEqualTo(30_000L);
      assertThat(aggregated.cachedTokens()).isEqualTo(21_000L);
      assertThat(aggregated.latestInputTokens()).isEqualTo(20_000L);
      assertThat(aggregated.latestCachedTokens()).isEqualTo(15_000L);

      // 隔离校验：其他账号查询同一会话返回 null。
      assertThat(budgetStore.promptCacheUsage("other-owner", conv.id())).isNull();

      // 6. 验证 RunLease 派发绑定也遵循会话覆盖。
      agentService.updateReasoningEffort(conv.id(), "low");
      RunLease lease =
          RunLease.builder()
              .ownerId(OWNER)
              .conversationId(conv.id())
              .taskId(taskId)
              .runId(runId)
              .sessionDigest("digest-it-1")
              .build();
      var bound = selections.beginRequest(lease, UUID.randomUUID().toString());
      assertThat(bound.options().reasoningEffort()).isEqualTo("low");

      sqlSession.rollback();
    }
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    when(provider.getObject()).thenReturn(instance);
    return provider;
  }
}
