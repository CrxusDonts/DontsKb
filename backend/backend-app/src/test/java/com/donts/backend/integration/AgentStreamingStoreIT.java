package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.infrastructure.events.EventSignal;
import com.donts.backend.identity.api.IdentityApi;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** 专用 PG/Redis 与真实 Spring 事务，证明提交可见后通知和回滚原子性。 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentStreamingStoreIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired TaskStreamStore streams;
  @Autowired ModelProfiles modelProfiles;
  @Autowired IdentityApi identity;
  @Autowired EventSignal signal;
  @Autowired PlatformTransactionManager transactionManager;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> Base64.getEncoder().encodeToString(new byte[32]));
  }

  @Test
  void rollbackDoesNotConsumeThinkingBudgetOrNotifyAndCommitIsImmediatelyReplayable()
      throws Exception {
    String owner =
        identity
            .initialize(
                "stream-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-stream-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(UUID.randomUUID().toString())
            .goal("思考事务")
            .build());
    var lease = tasks.claim().orElseThrow();
    long baseline = conversations.snapshot(owner, conversation).sequence();
    var transaction = new TransactionTemplate(transactionManager);
    try (var observer = signal.register(conversation)) {
      transaction.executeWithoutResult(
          status -> {
            streams.thinking(lease, "x".repeat(65536));
            try {
              assertThat(observer.await(Duration.ZERO)).isFalse();
            } catch (InterruptedException error) {
              throw new AssertionError(error);
            }
            status.setRollbackOnly();
          });
      assertThat(observer.await(Duration.ZERO)).isFalse();
      assertThat(conversations.events(owner, conversation, baseline)).isEmpty();
      transaction.executeWithoutResult(
          status -> {
            streams.thinking(lease, "提交后的思考");
            try {
              assertThat(observer.await(Duration.ZERO)).isFalse();
            } catch (InterruptedException error) {
              throw new AssertionError(error);
            }
          });
      assertThat(observer.await(Duration.ZERO)).isTrue();
      assertThat(conversations.events(owner, conversation, baseline))
          .singleElement()
          .satisfies(
              event -> {
                assertThat(event.kind()).isEqualTo("thinking_delta");
                assertThat(event.payload().text()).isEqualTo("提交后的思考");
                assertThat(event.payload().task()).isNull();
              });
      tasks.cancel(owner, lease.taskId());
      observer.await(Duration.ZERO);
      assertThatThrownBy(() -> streams.thinking(lease, "迟到思考"))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      assertThat(observer.await(Duration.ZERO)).isFalse();
    }
  }
}
