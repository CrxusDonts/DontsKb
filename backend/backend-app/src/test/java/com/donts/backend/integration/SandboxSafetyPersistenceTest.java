package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.domain.repository.EphemeralObjects;
import com.donts.backend.asset.domain.storage.ObjectStorage;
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
@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/agent_sandbox_test_[a-f0-9]+")
class SandboxSafetyPersistenceTest {
  @Autowired TaskStore tasks;
  @Autowired SandboxStore sandboxes;
  @Autowired SandboxCommands commands;
  @Autowired com.donts.backend.agent.application.sandbox.port.SandboxCommandStore commandStore;
  @Autowired WorkspaceCheckpoints checkpoints;
  @Autowired CheckpointStore checkpointStore;
  @Autowired WorkspaceArchives archives;
  @Autowired CodeArtifacts artifacts;
  @Autowired IdentityApi identity;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired AssetMaintenanceApi temporary;
  @Autowired ObjectStorage storage;
  @Autowired EphemeralObjects objects;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    SandboxDatabase.configure(registry);
  }

  record Execution(
      String owner,
      ExecutionIdentity.SessionReference session,
      TaskView task,
      ExecutionLease lease,
      SandboxRun run) {}

  Execution execution() throws Exception {
    String owner =
        identity
            .initialize(
                "sandbox-safe-" + UUID.randomUUID().toString().substring(0, 8),
                "isolated-sandbox-password")
            .id();
    var session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProfiles, owner);
    String conversation = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
    var task = tasks.enqueue(session, conversation, UUID.randomUUID().toString(), "检查点安全");
    sandboxes.activate(owner, task.id(), "fixed-template");
    var lease = tasks.claim().orElseThrow();
    var run =
        SandboxRun.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(owner)
            .taskId(task.id())
            .agentRunId(lease.runId())
            .goalRevision(lease.goalRevision())
            .fencing(lease.fencing())
            .epoch(1)
            .templateId("fixed-template")
            .operationId(UUID.randomUUID().toString())
            .status("running")
            .deadline(Instant.now().plusSeconds(600))
            .executionStatus("not_run")
            .revision(1)
            .build();
    sandboxes.insert(run);
    return new Execution(owner, session, task, lease, run);
  }

  byte[] archive() {
    try (var out = new java.io.ByteArrayOutputStream();
        var tar = new org.apache.commons.compress.archivers.tar.TarArchiveOutputStream(out)) {
      var entry = new org.apache.commons.compress.archivers.tar.TarArchiveEntry("main.py");
      entry.setSize(1);
      tar.putArchiveEntry(entry);
      tar.write(new byte[] {1});
      tar.closeArchiveEntry();
      tar.finish();
      return out.toByteArray();
    } catch (java.io.IOException failure) {
      throw new IllegalStateException(failure);
    }
  }

  CheckpointView agedCheckpoint(Execution value) {
    byte[] archive = archive();
    var saved = checkpoints.save(value.lease(), value.run().id(), "save", archive);
    String expired = JsonUtils.toJson(Instant.now().minus(Duration.ofDays(8)));
    jdbc.update(
        "UPDATE asset_ephemeral_objects SET expires_at=now()-interval '8 days' WHERE id=?",
        saved.temporaryObjectId());
    jdbc.update(
        "UPDATE agent_workspace_checkpoints SET expires_at=now()-interval '8 days',payload=jsonb_set(payload,'{expiresAt}',?::jsonb) WHERE id=?",
        expired,
        saved.id());
    return saved;
  }

  @Test
  void recoverySafetyUsesRealCommandLedgerAndLeaseFence() throws Exception {
    Execution value = execution();
    assertThatCode(() -> checkpoints.assertRecoverySafe(value.lease())).doesNotThrowAnyException();
    assertThatThrownBy(
            () ->
                checkpoints.assertRecoverySafe(
                    value.lease().toBuilder()
                        .goalRevision(value.lease().goalRevision() + 1)
                        .build()))
        .isInstanceOf(RuntimeException.class);
    commands.begin(value.lease(), value.run().id(), "uncertain", "hash");
    assertThatThrownBy(() -> checkpoints.assertRecoverySafe(value.lease()))
        .isInstanceOf(SandboxFailure.class)
        .hasMessageContaining("sandbox_command_unknown");
    assertThatThrownBy(() -> commands.begin(value.lease(), value.run().id(), "uncertain", "hash"))
        .isInstanceOf(SandboxFailure.class);
  }

  @Test
  void unknownBudgetMetricMustFailInsteadOfReturningTheTimeLimit() {
    assertThatThrownBy(
            () -> jdbc.queryForObject("SELECT agent_budget_limit('missing','time')", Integer.class))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
    assertThat(jdbc.queryForObject("SELECT agent_budget_limit('missing','millis')", Integer.class))
        .isEqualTo(300000);
  }

  @Test
  void providerCallIdsUpToTwoHundredCharactersPersistThroughCommandsAndCheckpoints()
      throws Exception {
    var value = execution();
    String call = "c".repeat(200);
    assertThat(commands.begin(value.lease(), value.run().id(), call, "hash").callId())
        .isEqualTo(call);
    byte[] archive = archive();
    assertThat(checkpoints.save(value.lease(), value.run().id(), "after:" + call, archive).state())
        .isEqualTo("saved");
    var manifest =
        CodeArtifactManifest.builder()
            .title("code")
            .runtime("python")
            .entrypoint("main.py")
            .files(
                List.of(
                    new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                    new CodeArtifactFile(
                        CodeFileRole.ENVIRONMENT,
                        "requirements.txt",
                        "requirements.txt",
                        null,
                        null)))
            .build();
    assertThat(artifacts.reserve(value.lease(), manifest, call, null).state())
        .isEqualTo("preparing");
  }

  @Test
  void activeCheckpointCannotBeDeletedByTheGenericSweep() throws Exception {
    var value = execution();
    var saved = agedCheckpoint(value);
    String key =
        objects.find(value.owner(), saved.temporaryObjectId()).orElseThrow().asset().objectKey();
    checkpoints.expireDue();
    assertThat(storage.exists(key)).isTrue();
    assertThat(objects.find(value.owner(), saved.temporaryObjectId()).orElseThrow().state())
        .isEqualTo(TemporaryAssetState.STORED);
  }

  @Test
  void startingAResumeAfterSelectionStillPreventsCheckpointDeletion() throws Exception {
    var value = execution();
    var saved = agedCheckpoint(value);
    var current = sandboxes.find(value.owner(), value.run().id()).orElseThrow();
    sandboxes.save(
        current.toBuilder().status("closed").revision(current.revision() + 1).build(),
        current.revision());
    tasks.finish(value.lease(), null, "interrupted");
    var interleaved =
        mock(CheckpointStore.class, org.mockito.AdditionalAnswers.delegatesTo(checkpointStore));
    doAnswer(
            ignored -> {
              var selected = checkpointStore.expired();
              assertThat(selected).anyMatch(c -> c.id().equals(saved.id()));
              tasks.resume(value.session(), value.task().id(), UUID.randomUUID().toString(), 1);
              var resumed = tasks.claim().orElseThrow();
              assertThat(resumed.taskId()).isEqualTo(value.task().id());
              return selected;
            })
        .when(interleaved)
        .expired();
    var cleanup =
        new WorkspaceCheckpoints(
            tasks,
            sandboxes,
            interleaved,
            SandboxDatabase.provider(AssetMaintenanceApi.class, temporary),
            archives,
            Clock.systemUTC(),
            mock(com.donts.backend.agent.application.sandbox.port.SandboxCommandStore.class));
    String key =
        objects.find(value.owner(), saved.temporaryObjectId()).orElseThrow().asset().objectKey();
    cleanup.expireDue();
    assertThat(storage.exists(key)).isTrue();
    assertThat(checkpointStore.find(value.owner(), saved.id()).orElseThrow().state())
        .isEqualTo("saved");
  }

  @Test
  void cleanupCannotDeletePhysicalObjectSharedByActiveCheckpoint() throws Exception {
    var value = execution();
    byte[] bytes = archive();
    var old = checkpoints.save(value.lease(), value.run().id(), "write:one", bytes);
    var alias =
        checkpoints.saveBefore(value.lease(), value.run().id(), "before:call", bytes, bytes);
    assertThat(alias.id()).isNotEqualTo(old.id());
    assertThat(alias.temporaryObjectId()).isEqualTo(old.temporaryObjectId());
    jdbc.update(
        "UPDATE agent_workspace_checkpoints SET expires_at=now()-interval '1 second' WHERE id=?",
        old.id());
    jdbc.update("UPDATE agent_tasks SET status='blocked' WHERE id=?", value.task().id());
    assertThat(checkpointStore.claimExpiration(old)).isFalse();
    String key =
        objects.find(value.owner(), old.temporaryObjectId()).orElseThrow().asset().objectKey();
    checkpoints.expireDue();
    assertThat(storage.exists(key)).isTrue();
  }

  @Test
  void unchangedWorkspaceReusesBytesWhileAfterKeepsIndependentArchive() throws Exception {
    var value = execution();
    byte[] bytes = archive();
    var traced =
        mock(AssetMaintenanceApi.class, org.mockito.AdditionalAnswers.delegatesTo(temporary));
    var service =
        new WorkspaceCheckpoints(
            tasks,
            sandboxes,
            checkpointStore,
            SandboxDatabase.provider(AssetMaintenanceApi.class, traced),
            archives,
            Clock.systemUTC(),
            commandStore);
    var initial = service.save(value.lease(), value.run().id(), "write:one", bytes);
    String fingerprint = WorkspaceFingerprint.of(archives.unpack(bytes));
    var before =
        service.saveBeforeWithFingerprint(
            value.lease(),
            value.run().id(),
            "before:one",
            fingerprint,
            () -> {
              throw new AssertionError("unchanged workspace must not archive again");
            });
    var after = service.save(value.lease(), value.run().id(), "after:one", bytes);
    assertThat(before.id()).isNotEqualTo(initial.id());
    assertThat(before.temporaryObjectId()).isEqualTo(initial.temporaryObjectId());
    assertThat(after.id()).isNotEqualTo(before.id());
    assertThat(after.temporaryObjectId()).isNotEqualTo(before.temporaryObjectId());
    var uploads = org.mockito.ArgumentCaptor.forClass(byte[].class);
    verify(traced, times(2))
        .putTemporary(anyString(), anyString(), any(), anyString(), anyString(), uploads.capture());
    assertThat(uploads.getAllValues())
        .allSatisfy(upload -> assertThat(upload).hasSize(bytes.length));
    verify(traced, times(1)).readTemporary(value.owner(), initial.temporaryObjectId());
    assertThat(checkpoints.restore(value.lease()).orElseThrow())
        .extracting(WorkspaceFile::relativePath)
        .containsExactly("main.py");
  }
}
