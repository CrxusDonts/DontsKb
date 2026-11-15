package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.infrastructure.persistence.tavily.*;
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

/** 只接受显式专用TEST_DATABASE_URL；测试脚本创建并清理自身临时容器。 */
@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/tavily_test_[a-f0-9]+")
class TavilyPersistenceTest {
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
    if (System.getenv("TAVILY_TEST_SCHEMA_TARGET") != null) {
      configuration.target(System.getenv("TAVILY_TEST_SCHEMA_TARGET"));
    }
    configuration.load().migrate();
    try (Connection c = source.getConnection();
        Statement s = c.createStatement()) {
      s.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES ('"
              + OWNER
              + "','tavily_test_owner','fixture-unused')");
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
            new Environment("tavily-isolated-test", new JdbcTransactionFactory(), source));
    mybatis.setMapUnderscoreToCamelCase(true);
    mybatis.setArgNameBasedConstructorAutoMapping(true);
    mybatis.addMapper(TavilyResearchMapper.class);
    sessions = new SqlSessionFactoryBuilder().build(mybatis);
  }

  TavilyResearchJob candidate(long revision) {
    return TavilyResearchJob.builder()
        .id(UUID.randomUUID().toString())
        .ownerId(OWNER)
        .taskId(TASK)
        .goalRevision(revision)
        .inputHash("a".repeat(64))
        .credentialVersion("b".repeat(64))
        .state(TavilyResearchState.PREPARED)
        .build();
  }

  ExecutionLease scope(long revision) {
    return ExecutionLease.builder().ownerId(OWNER).taskId(TASK).goalRevision(revision).build();
  }

  @Test
  void replaysAndTransitionsTheOriginalRowWithoutLosingItsRemoteHandle() {
    try (SqlSession session = sessions.openSession(true)) {
      MybatisTavilyResearchStore store =
          new MybatisTavilyResearchStore(session.getMapper(TavilyResearchMapper.class));
      TavilyResearchJob first = store.reserve(candidate(1));
      assertThat(store.reserve(candidate(1)).id()).isEqualTo(first.id());
      String remote = UUID.randomUUID().toString();
      store.submitted(first.id(), remote);
      store.failed(first.id(), "cancelled", true);
      TavilyResearchJob saved = store.find(scope(1)).orElseThrow();
      assertThat(saved.state()).isEqualTo(TavilyResearchState.SUBMITTED);
      assertThat(saved.requestId()).isEqualTo(remote);
      store.completed(first.id());
      store.failed(first.id(), "late-old-worker", false);
      assertThat(store.find(scope(1)).orElseThrow().state())
          .isEqualTo(TavilyResearchState.COMPLETED);
      assertThat(store.find(scope(1).toBuilder().ownerId(UUID.randomUUID().toString()).build()))
          .isEmpty();
      assertThat(store.find(scope(1).toBuilder().taskId(UUID.randomUUID().toString()).build()))
          .isEmpty();
      assertThat(store.find(scope(2))).isEmpty();
    }
  }

  @Test
  void concurrentIntentReservationsHaveOneAuthorityAndOneDispatchWinner() throws Exception {
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
      List<Future<String>> pending = new ArrayList<>();
      for (int i = 0; i < 2; i++)
        pending.add(
            pool.submit(
                () -> {
                  try (SqlSession session = sessions.openSession(true)) {
                    ready.countDown();
                    start.await();
                    return new MybatisTavilyResearchStore(
                            session.getMapper(TavilyResearchMapper.class))
                        .reserve(candidate(3))
                        .id();
                  }
                }));
      assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
      start.countDown();
      assertThat(pending.get(0).get(5, TimeUnit.SECONDS))
          .isEqualTo(pending.get(1).get(5, TimeUnit.SECONDS));
    }
    try (Connection c = source.getConnection();
        Statement s = c.createStatement();
        ResultSet r =
            s.executeQuery("SELECT count(*) FROM agent_tavily_research WHERE goal_revision=3")) {
      assertThat(r.next()).isTrue();
      assertThat(r.getInt(1)).isEqualTo(1);
    }
  }

  @Test
  void preparedCrashAndDefinitiveRejectionAreDurableTerminalBarriers() {
    try (SqlSession session = sessions.openSession(true)) {
      MybatisTavilyResearchStore store =
          new MybatisTavilyResearchStore(session.getMapper(TavilyResearchMapper.class));
      TavilyResearchJob first = store.reserve(candidate(4));
      store.failed(first.id(), "timeout", true);
      assertThat(store.find(scope(4)).orElseThrow().state()).isEqualTo(TavilyResearchState.UNKNOWN);
      store.submitted(first.id(), UUID.randomUUID().toString());
      assertThat(store.find(scope(4)).orElseThrow().requestId()).isNull();
      TavilyResearchJob rejected = store.reserve(candidate(5));
      store.failed(rejected.id(), "authorization_failed", false);
      assertThat(store.reserve(candidate(5)).state()).isEqualTo(TavilyResearchState.FAILED);
    }
  }
}
