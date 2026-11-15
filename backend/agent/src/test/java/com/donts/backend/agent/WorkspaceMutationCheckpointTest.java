package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.infrastructure.engine.AgentToolCatalog;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxToolBindings;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.publisher.Mono;

class WorkspaceMutationCheckpointTest {
  @org.junit.jupiter.api.Test
  void loadingAnArtifactCheckpointsTheChangedWorkspaceBeforeReturningSuccess() throws Exception {
    var fixture = new UnifiedHarnessTest();
    var files =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles.class);
    var checkpoints =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints.class);
    var code =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.codeartifact.CodeArtifacts.class);
    var remote =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.infrastructure.sandbox.FencedSandbox.class);
    var runs =
        org.mockito.Mockito.mock(com.donts.backend.agent.application.sandbox.SandboxRuns.class);
    var skills =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills.class);
    org.mockito.Mockito.when(
            skills.repository(
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
        .thenReturn(
            org.mockito.Mockito.mock(
                io.agentscope.core.skill.repository.AgentSkillRepository.class));
    var session =
        new com.donts.backend.agent.infrastructure.sandbox.E2bRunSession(
            remote,
            com.donts.backend.agent.application.sandbox.dto.SandboxRun.builder()
                .credentialVersion("version")
                .id("sandbox")
                .ownerId("owner")
                .build(),
            runs,
            SandboxFixtures.connection());
    org.mockito.Mockito.when(remote.materialize()).thenReturn(remote);
    var loaded = new java.util.concurrent.atomic.AtomicBoolean();
    org.mockito.Mockito.when(
            files.load(
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any()))
        .thenAnswer(
            c -> {
              loaded.set(true);
              return null;
            });
    org.mockito.Mockito.when(remote.checkpoint())
        .thenAnswer(
            c -> {
              assertThat(loaded).isTrue();
              return new byte[] {1};
            });
    var execution =
        new com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution(
            org.mockito.Mockito.mock(
                com.donts.backend.agent.infrastructure.sandbox.E2bSessionBridge.class),
            files,
            checkpoints,
            new com.donts.backend.agent.infrastructure.engine.sandbox.CodeArtifactTools(
                code, files, reactor.core.scheduler.Schedulers.immediate()),
            code,
            runs,
            skills,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.sandbox.SandboxRunArchives.class));
    var middleware =
        new com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware(
            fixture.tasks,
            fixture.lease,
            () -> true,
            reactor.core.scheduler.Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
    var baseToolkit = fixture.toolkit();
    var expected = new java.util.HashSet<String>(baseToolkit.getToolNames());
    expected.addAll(
        com.donts.backend.agent.infrastructure.engine.AgentToolCatalog.SANDBOX_FILESYSTEM_NAMES);
    expected.addAll(
        java.util.Set.of(
            "prepare_code_artifact",
            "commit_code_artifact",
            "find_code_artifacts",
            "load_code_artifact"));
    var asks = new java.util.HashSet<String>(expected);
    asks.retainAll(com.donts.backend.agent.infrastructure.engine.AgentToolCatalog.WRITES);
    var snapshot =
        com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
            .schemaVersion(1)
            .toolContractVersion(2)
            .taskId("task")
            .admissionGoalRevision(1)
            .kind(com.donts.backend.agent.domain.task.model.TaskKind.AGENT)
            .toolNames(expected)
            .askToolNames(asks)
            .artifactKinds(
                Set.copyOf(
                    com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.CODES))
            .mcpScopes(
                List.of(
                    org.mockito.Mockito.mock(
                        com.donts.backend.agent.application.mcp.dto.McpScope.class)))
            .skills(List.of())
            .sandboxEnabled(true)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    try (var harness =
        execution.harness(
            org.mockito.Mockito.mock(io.agentscope.core.model.Model.class),
            new io.agentscope.core.state.InMemoryAgentStateStore(),
            baseToolkit,
            middleware,
            fixture.lease,
            new com.donts.backend.agent.infrastructure.sandbox.DemandSandbox(() -> session),
            () -> true,
            snapshot)) {
      var arguments =
          Map.<String, Object>of("artifactId", UUID.randomUUID().toString(), "version", 1);
      var tool =
          ToolUseBlock.builder().id("load1").name("load_code_artifact").input(arguments).build();
      var parameter =
          ToolCallParam.builder()
              .toolUseBlock(tool)
              .input(arguments)
              .runtimeContext(RuntimeContext.empty())
              .build();
      harness.getToolkit().getTool("load_code_artifact").callAsync(parameter).block();
      org.mockito.Mockito.verify(checkpoints)
          .save(fixture.lease, "sandbox", "after:load1", new byte[] {1});
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"write_file", "edit_file"})
  void fileSuccessIsCheckpointedAfterWritingBeforeTheToolResultCanBeSaved(String name) {
    var workspace = new AtomicReference<>("old");
    var toolkit = tools(workspace);
    List<String> checkpoints = new ArrayList<>();
    SandboxToolBindings.bind(toolkit, call -> checkpoints.add(workspace.get()));
    toolkit.getTool(name).callAsync(call(name)).block();
    assertThat(checkpoints).containsExactly("new");
  }

  @ParameterizedTest
  @ValueSource(strings = {"write_file", "edit_file"})
  void checkpointFailureAfterAWriteCannotReturnASuccessfulToolResult(String name) {
    var workspace = new AtomicReference<>("old");
    var toolkit = tools(workspace);
    SandboxToolBindings.bind(
        toolkit,
        call -> {
          throw new SandboxFailure("workspace_checkpoint_failed");
        });
    assertThatThrownBy(() -> toolkit.getTool(name).callAsync(call(name)).block())
        .isInstanceOf(SandboxFailure.class);
    assertThat(workspace).hasValue("new");
  }

  private Toolkit tools(AtomicReference<String> workspace) {
    var toolkit = new Toolkit();
    for (String name : AgentToolCatalog.SANDBOX_FILESYSTEM_NAMES) {
      var definition =
          ToolBase.builder().name(name).description(name).inputSchema(Map.of("type", "object"));
      toolkit.registerTool(
          new ToolBase(definition) {
            public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
              return Mono.fromCallable(
                  () -> {
                    workspace.set("new");
                    return ToolResultBlock.text("written");
                  });
            }
          });
    }
    return toolkit;
  }

  private ToolCallParam call(String name) {
    var tool =
        ToolUseBlock.builder().id("write1").name(name).input(Map.of("path", "main.py")).build();
    return ToolCallParam.builder()
        .toolUseBlock(tool)
        .input(tool.getInput())
        .runtimeContext(RuntimeContext.empty())
        .build();
  }
}
