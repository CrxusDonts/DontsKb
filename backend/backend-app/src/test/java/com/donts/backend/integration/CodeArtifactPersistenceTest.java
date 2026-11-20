package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeskill.*;
import com.donts.backend.agent.application.codeskill.dto.*;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.*;
import com.donts.backend.identity.api.*;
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
class CodeArtifactPersistenceTest {
  @Autowired com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints checkpoints;
  @Autowired AssetMaintenanceApi temporary;
  @Autowired com.donts.backend.asset.domain.storage.ObjectStorage objects;
  @Autowired TaskStore tasks;
  @Autowired SandboxStore sandboxes;
  @Autowired CodeArtifacts artifacts;
  @Autowired CodeArtifactQuery query;
  @Autowired AssetApi assets;
  @Autowired IdentityApi identity;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired JdbcTemplate jdbc;
  @Autowired CodeSkills skills;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    SandboxDatabase.configure(registry);
  }

  @Test
  void realFencedPublicationReplayOwnerIsolationAndSkillSurviveFreshQueries() throws Exception {
    String owner =
        identity
            .initialize(
                "code-" + UUID.randomUUID().toString().substring(0, 8), "isolated-code-password")
            .id();
    var session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProfiles, owner);
    var conversation = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
    var model = new ModelView("contract-model", "deterministic", "contract-v1", true, "responses");
    var task = tasks.enqueue(session, conversation, UUID.randomUUID().toString(), "代码归档");
    sandboxes.activate(owner, task.id(), "fixed-template");
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    var execution =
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
            .deadline(java.time.Instant.now().plusSeconds(600))
            .executionStatus("not_run")
            .revision(1)
            .build();
    sandboxes.insert(execution);
    var manifest =
        CodeArtifactManifest.builder()
            .title("绘图代码")
            .entrypoint("main.py")
            .runtime("python")
            .files(
                List.of(
                    new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                    new CodeArtifactFile(
                        CodeFileRole.ENVIRONMENT, "runtime.json", "runtime.json", null, null),
                    new CodeArtifactFile(
                        CodeFileRole.OUTPUTS, "result.txt", "result.txt", null, null)))
            .build();
    var draft = artifacts.reserve(lease, manifest, "prepare-once", null);
    assertThatThrownBy(() -> artifacts.commit(lease, draft.id()))
        .isInstanceOf(RuntimeException.class);
    for (var file : manifest.files()) {
      byte[] bytes =
          (file.workspacePath() + "-v1").getBytes(java.nio.charset.StandardCharsets.UTF_8);
      var received = artifacts.receive(lease, draft.id(), file.workspacePath(), bytes);
      assertThat(artifacts.receive(lease, draft.id(), file.workspacePath(), bytes))
          .isEqualTo(received);
      assertThat(assets.read(owner, received.id()).bytes()).isEqualTo(bytes);
    }
    var receipt = artifacts.commit(lease, draft.id());
    assertThat(artifacts.commit(lease, draft.id())).isEqualTo(receipt);
    assertThat(query.list(owner, "绘图", null, 20).items()).hasSize(1);
    assertThat(query.get(owner, draft.artifactId(), 1).receipt()).isEqualTo(receipt);
    assertThatThrownBy(() -> query.get(UUID.randomUUID().toString(), draft.artifactId(), 1))
        .isInstanceOf(RuntimeException.class);
    assertThat(
            jdbc.queryForList(
                "SELECT object_key FROM assets WHERE owner_id=?", String.class, owner))
        .allMatch(
            k ->
                k.startsWith(
                    "agent/" + owner + "/artifacts/" + draft.artifactId() + "/versions/v1/"));
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_events WHERE task_id=? AND kind='code_artifact_ready'",
                Integer.class,
                task.id()))
        .isEqualTo(1);
    assertThat(tasks.snapshot(owner, conversation).tasks().getFirst().codeArtifacts()).hasSize(1);
    var command =
        CodeSkillCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0)
            .artifact(new CodeArtifactRef(draft.artifactId(), 1))
            .name("plot-test")
            .description("绘图")
            .entrypoint("main.py")
            .parameters("input")
            .build();
    var published = skills.publish(owner, command);
    assertThat(skills.publish(owner, command)).isEqualTo(published);
    assertThat(skills.active(owner)).contains(published);
    assertThat(skills.active(UUID.randomUUID().toString())).isEmpty();
    assertThatThrownBy(
            () -> skills.publish(owner, command.toBuilder().description("changed").build()))
        .isInstanceOf(RuntimeException.class);
    String revoke = UUID.randomUUID().toString();
    var revoked = skills.revoke(owner, published.id(), revoke, 1);
    assertThat(skills.revoke(owner, published.id(), revoke, 1)).isEqualTo(revoked);
    assertThat(skills.active(owner)).isEmpty();
    tasks.finish(lease, "代码已保存", null);
    assertThat(tasks.snapshot(owner, conversation).tasks().getFirst().status())
        .isEqualTo("completed");
  }

  @Test
  void checkpointBytesRestoreExpireAndNeverBecomePermanentAssets() throws Exception {
    String owner =
        identity
            .initialize(
                "checkpoint-" + UUID.randomUUID().toString().substring(0, 8),
                "isolated-code-password")
            .id();
    var session = SandboxDatabase.liveSession(owner);
    SandboxDatabase.configureDefaultModel(modelProfiles, owner);
    var conversation = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
    var task = tasks.enqueue(session, conversation, UUID.randomUUID().toString(), "checkpoint");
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
            .deadline(java.time.Instant.now().plusSeconds(60))
            .executionStatus("not_run")
            .revision(1)
            .build();
    sandboxes.insert(run);
    var out = new java.io.ByteArrayOutputStream();
    try (var tar = new org.apache.commons.compress.archivers.tar.TarArchiveOutputStream(out)) {
      var entry = new org.apache.commons.compress.archivers.tar.TarArchiveEntry("main.py");
      byte[] code = "print(1)".getBytes(java.nio.charset.StandardCharsets.UTF_8);
      entry.setSize(code.length);
      tar.putArchiveEntry(entry);
      tar.write(code);
      tar.closeArchiveEntry();
    }
    var saved = checkpoints.save(lease, run.id(), "before-command", out.toByteArray());
    assertThat(saved.state()).isEqualTo("saved");
    assertThat(checkpoints.restore(lease).orElseThrow().getFirst().relativePath())
        .isEqualTo("main.py");
    String key =
        jdbc.queryForObject(
            "SELECT object_key FROM asset_ephemeral_objects WHERE id=?",
            String.class,
            saved.temporaryObjectId());
    assertThat(objects.exists(key)).isTrue();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM assets WHERE owner_id=?", Integer.class, owner))
        .isZero();
    var current = sandboxes.find(owner, run.id()).orElseThrow();
    assertThat(
            sandboxes.save(
                current.toBuilder().status("closed").revision(current.revision() + 1).build(),
                current.revision()))
        .isTrue();
    tasks.finish(lease, "checkpoint bytes expired", null);
    jdbc.update(
        "UPDATE agent_workspace_checkpoints SET expires_at=now()-interval '1 second',payload=jsonb_set(payload,'{expiresAt}',to_jsonb('2020-01-01T00:00:00Z'::text)) WHERE id=?",
        saved.id());
    checkpoints.expireDue();
    assertThat(objects.exists(key)).isFalse();
    assertThat(
            jdbc.queryForObject(
                "SELECT state FROM asset_ephemeral_objects WHERE id=?",
                String.class,
                saved.temporaryObjectId()))
        .isEqualTo("expired");
    assertThatThrownBy(() -> temporary.readTemporary(owner, saved.temporaryObjectId()))
        .isInstanceOf(RuntimeException.class);
    assertThat(tasks.snapshot(owner, conversation).tasks().getFirst().sandbox().resumable())
        .isFalse();
  }
}
