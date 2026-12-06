package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.util.List;
import java.util.Set;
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

/** 在独立数据库验证准入快照与任务同事务、不可覆盖和归属隔离。 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentCapabilityStoreIT {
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
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired CapabilityStore capabilities;
  @Autowired IdentityApi identity;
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
        () -> java.util.Base64.getEncoder().encodeToString(new byte[32]));
  }

  @Test
  void freezesWithinAdmissionAndRejectsOverwriteOrCrossOwner() {
    String owner =
        identity
            .initialize(
                "cap-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-capability-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    String operation = UUID.randomUUID().toString();
    EnqueueTaskCommand command =
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(operation)
            .goal("能力")
            .executionInputs(ExecutionInputs.empty())
            .build();
    var task = tasks.enqueue(command);
    CapabilitySnapshot snapshot = capabilities.find(owner, task.id()).orElseThrow();
    assertThat(snapshot.toolNames())
        .contains("read_ref", "search", "read_doc", "write_doc", "edit_doc", "create_capture")
        .doesNotContain(
            "execute",
            "write_file",
            "mcp_discover",
            "mcp_call",
            "web_search",
            "web_fetch",
            "render_diagram");
    assertThat(snapshot.askToolNames()).contains("write_doc", "edit_doc", "create_capture");
    assertThat(capabilities.find(UUID.randomUUID().toString(), task.id())).isEmpty();
    assertThatCode(() -> capabilities.insert(owner, snapshot)).doesNotThrowAnyException();
    CapabilitySnapshot changed =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(task.id())
            .admissionGoalRevision(1)
            .toolNames(Set.of("execute"))
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .build();
    assertThatThrownBy(() -> capabilities.insert(owner, changed))
        .isInstanceOf(BusinessException.class);
    assertThat(capabilities.find(owner, task.id())).contains(snapshot);
    assertThat(tasks.enqueue(command).id()).isEqualTo(task.id());

    String otherConversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    String[] rolledBack = new String[1];
    new TransactionTemplate(transactionManager)
        .executeWithoutResult(
            status -> {
              EnqueueTaskCommand rollbackCommand =
                  EnqueueTaskCommand.builder()
                      .session(session)
                      .conversationId(otherConversation)
                      .operationId(UUID.randomUUID().toString())
                      .goal("回滚")
                      .executionInputs(ExecutionInputs.empty())
                      .build();
              rolledBack[0] = tasks.enqueue(rollbackCommand).id();
              status.setRollbackOnly();
            });
    assertThat(capabilities.find(owner, rolledBack[0])).isEmpty();
  }
}
