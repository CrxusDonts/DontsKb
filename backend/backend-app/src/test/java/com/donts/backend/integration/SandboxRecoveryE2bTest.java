package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.AdditionalAnswers.delegatesTo;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.*;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=true"})
@EnabledIfEnvironmentVariable(named = "TEST_REAL_E2B", matches = "true")
class SandboxRecoveryE2bTest {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles profiles;
  @Autowired com.donts.backend.agent.application.serviceconfig.ToolServiceSettings serviceSettings;
  @Autowired TaskFence fence;
  @Autowired SandboxStore store;
  @Autowired IdentityApi identity;
  @Autowired ExecutionIdentity executionIdentity;
  @Autowired SandboxAvailability availability;
  @Autowired E2bControlClient realControl;
  @Autowired E2bRuntime runtime;
  @Autowired SandboxStateVault vault;
  @Autowired SandboxCommands commands;
  @Autowired WorkspaceCheckpoints checkpoints;
  @Autowired WorkspaceFiles files;
  @Autowired SandboxSkillProjector skillProjector;
  @Autowired SandboxRunArchives archives;
  @Autowired Clock clock;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    SandboxDatabase.configure(registry);
  }

  @Test
  void controlledRenewalFailureRestoresOriginalBytesInNewRealInstance() throws Exception {
    String owner =
        identity
            .initialize(
                "sandbox-recovery-" + UUID.randomUUID().toString().substring(0, 8),
                "isolated-sandbox-password")
            .id();
    PersonalModelFixture.select(modelProviders, profiles, owner);
    var session = SandboxDatabase.liveSession(owner);
    var service =
        com.donts.backend.agent.application.serviceconfig.dto.ToolServiceSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0)
            .enabled(true)
            .apiKey(Objects.requireNonNull(System.getenv("TEST_E2B_API_KEY")))
            .templateId(Objects.requireNonNull(System.getenv("TEST_E2B_TEMPLATE_ID")))
            .build();
    serviceSettings.save(session, "e2b", service);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("恢复沙箱")
                .build());
    var lease = tasks.claim().orElseThrow();
    SandboxControl control = mock(SandboxControl.class, delegatesTo(realControl));
    doThrow(new SandboxFailure(SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE))
        .when(control)
        .renew(anyString(), anyString(), anyString(), anyInt());
    var runs = new SandboxRuns(fence, store, executionIdentity, availability, control, clock);
    var bridge = new E2bSessionBridge(runtime, runs, store, vault, commands);
    var execution =
        new SandboxExecution(
            bridge,
            files,
            checkpoints,
            runs,
            skillProjector,
            archives,
            null,
            null,
            null,
            null,
            null,
            null,
            null);
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(task.id())
            .admissionGoalRevision(1)
            .toolNames(Set.of())
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .executionInputs(ExecutionInputs.empty())
            .build();
    var demand = execution.demand(lease, snapshot);
    String originalId = null;
    String replacementId = null;
    try {
      byte[] content =
          "renewal-recovery-original".getBytes(java.nio.charset.StandardCharsets.UTF_8);
      demand.uploadFile("main.py", content);
      var old = demand.current().orElseThrow();
      originalId = old.getRun().id();
      Instant near = Instant.now().plusSeconds(30);
      jdbc.update(
          "UPDATE agent_sandbox_runs SET deadline=?,payload=jsonb_set(payload,'{deadline}',?::jsonb) WHERE id=?",
          java.sql.Timestamp.from(near),
          JsonUtils.toJson(near),
          originalId);
      assertThatThrownBy(
              () -> old.sandbox().checkRenewal(() -> runs.renewIfNeeded(lease, old.getRun().id())))
          .isInstanceOf(SandboxFailure.class);
      demand.throwIfFailed();
      var replacement = demand.current().orElseThrow();
      replacementId = replacement.getRun().id();
      assertThat(replacementId).isNotEqualTo(originalId);
      assertThat(demand.downloadFile("main.py")).isEqualTo(content);
      assertThat(runs.require(owner, originalId).status()).isEqualTo("closed");
      verify(control).renew(anyString(), anyString(), anyString(), anyInt());
    } finally {
      demand.close();
    }
    assertThat(runs.require(owner, replacementId).status()).isEqualTo("closed");
  }
}
