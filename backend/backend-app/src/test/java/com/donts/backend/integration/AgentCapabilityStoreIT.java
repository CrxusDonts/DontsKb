package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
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

/** 在独立数据库验证准入快照与任务同事务、不可覆盖和归属隔离。 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentCapabilityStoreIT {
  @Container
  static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17.6-alpine");

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired TaskStore tasks;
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
    PersonalModelFixture.select(modelProfiles, owner);
    SessionReference session = new SessionReference(owner, "a".repeat(64));
    String conversation = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
    ModelView model =
        new ModelView("contract", "deterministic-only", "contract-v1", true, "responses");
    String operation = UUID.randomUUID().toString();
    var task =
        tasks.enqueue(
            session,
            conversation,
            operation,
            "能力",
            TaskKind.AGENT,
            List.of(),
            ExecutionInputs.empty());
    CapabilitySnapshot snapshot = capabilities.find(owner, task.id()).orElseThrow();
    assertThat(snapshot.toolNames())
        .contains("search_knowledge", "apply_document_candidate")
        .doesNotContain(
            "execute",
            "write_file",
            "query_connection",
            "prepare_connection_action",
            "tavily_search");
    assertThat(snapshot.askToolNames()).contains("apply_document_candidate");
    assertThat(capabilities.find(UUID.randomUUID().toString(), task.id())).isEmpty();
    assertThatCode(() -> capabilities.insert(owner, snapshot)).doesNotThrowAnyException();
    CapabilitySnapshot changed =
        new CapabilitySnapshot(
            1,
            task.id(),
            1,
            TaskKind.AGENT,
            Set.of("execute"),
            Set.of(),
            Set.of(),
            List.of(),
            List.of(),
            false,
            ExecutionInputs.empty(),
            2);
    assertThatThrownBy(() -> capabilities.insert(owner, changed))
        .isInstanceOf(BusinessException.class);
    assertThat(capabilities.find(owner, task.id())).contains(snapshot);
    assertThat(
            tasks
                .enqueue(
                    session,
                    conversation,
                    operation,
                    "能力",
                    TaskKind.AGENT,
                    List.of(),
                    ExecutionInputs.empty())
                .id())
        .isEqualTo(task.id());

    String otherConversation = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
    String[] rolledBack = new String[1];
    new TransactionTemplate(transactionManager)
        .executeWithoutResult(
            status -> {
              rolledBack[0] =
                  tasks
                      .enqueue(
                          session,
                          otherConversation,
                          UUID.randomUUID().toString(),
                          "回滚",
                          TaskKind.AGENT,
                          List.of(),
                          ExecutionInputs.empty())
                      .id();
              status.setRollbackOnly();
            });
    assertThat(capabilities.find(owner, rolledBack[0])).isEmpty();
    for (TaskKind kind :
        List.of(
            TaskKind.ANSWER, TaskKind.RESEARCH, TaskKind.EDIT, TaskKind.COLLECT, TaskKind.ACTION)) {
      String legacyConversation =
          tasks.createConversation(owner, UUID.randomUUID().toString()).id();
      assertThatThrownBy(
              () ->
                  tasks.enqueue(
                      session,
                      legacyConversation,
                      UUID.randomUUID().toString(),
                      "旧类型",
                      kind,
                      List.of(),
                      ExecutionInputs.empty()))
          .isInstanceOf(BusinessException.class);
    }
  }
}
