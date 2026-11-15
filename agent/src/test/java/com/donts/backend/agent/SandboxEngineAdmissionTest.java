package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.completion.CompletionReviewer;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.nio.file.Path;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.scheduler.Schedulers;

class SandboxEngineAdmissionTest {
  @Test
  void existingHostWorkspaceDoesNotStartSandboxDuringHarnessConstruction(@TempDir Path workspace) {
    String previous = System.getProperty("agentscope.workspace");
    try {
      System.setProperty("agentscope.workspace", workspace.toString());
      remoteEnvironmentIsRequestedOnlyWhenTheModelUsesExecutionTools(false);
      remoteEnvironmentIsRequestedOnlyWhenTheModelUsesExecutionTools(true);
    } finally {
      if (previous == null) {
        System.clearProperty("agentscope.workspace");
      } else {
        System.setProperty("agentscope.workspace", previous);
      }
    }
  }

  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void remoteEnvironmentIsRequestedOnlyWhenTheModelUsesExecutionTools(boolean execute) {
    var fixture = new UnifiedHarnessTest();
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(fixture.lease)).thenThrow(new SandboxFailure("sandbox_unavailable"));
    var skills = mock(SandboxSkills.class);
    when(skills.repository(eq(fixture.lease), any()))
        .thenReturn(mock(io.agentscope.core.skill.repository.AgentSkillRepository.class));
    var code = mock(CodeArtifacts.class);
    var files = mock(WorkspaceFiles.class);
    when(files.inputs(fixture.lease))
        .thenReturn(
            new com.donts.backend.agent.application.sandbox.dto.ExecutionInputs(
                List.of(),
                new com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef(
                    "00000000-0000-4000-8000-000000000001", 3)));
    var sandbox =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            new CodeArtifactTools(code, files, Schedulers.immediate()),
            code,
            mock(SandboxRuns.class),
            skills,
            mock(SandboxRunArchives.class));
    Set<String> frozenNames = new HashSet<>(UnifiedHarnessTest.EXPECTED);
    frozenNames.addAll(AgentToolCatalog.SANDBOX_NAMES);
    frozenNames.remove("load_skill_through_path");
    frozenNames.addAll(
        Set.of(
            "revise_document_candidate",
            "discard_document_candidate",
            "revise_document_artifact",
            "discard_document_artifact",
            "read_execution_result"));
    var modelCalls = new java.util.concurrent.atomic.AtomicInteger();
    var models = mock(AgentModelFactory.class);
    when(models.createBound(any()))
        .thenReturn(
            fixture.model(
                (messages, tools) -> {
                  modelCalls.incrementAndGet();
                  assertThat(com.donts.backend.common.json.JsonUtils.toJson(messages))
                      .contains("00000000-0000-4000-8000-000000000001")
                      .contains("已选择的执行材料");
                  for (var message : messages) {
                    if (message.getRole() == MsgRole.TOOL) {
                      throw new AssertionError(
                          "Unexpected continuation after execution failure: "
                              + com.donts.backend.common.json.JsonUtils.toJson(message));
                    }
                  }
                  assertThat(tools)
                      .extracting(tool -> tool.getName())
                      .containsExactlyInAnyOrderElementsOf(frozenNames);
                  return ChatResponse.builder()
                      .content(
                          List.of(
                              execute
                                  ? ToolUseBlock.builder()
                                      .id("run")
                                      .name("execute")
                                      .content("{\"command\":\"true\"}")
                                      .input(Map.of("command", "true"))
                                      .build()
                                  : TextBlock.builder().text("直接回答").build()))
                      .finishReason(execute ? "tool_calls" : "stop")
                      .build();
                }));
    when(fixture.tasks.fenced(any(), any()))
        .thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var snapshot =
        com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
            .toolContractVersion(2)
            .schemaVersion(1)
            .taskId("task")
            .admissionGoalRevision(1)
            .kind(com.donts.backend.agent.domain.task.model.TaskKind.AGENT)
            .toolNames(frozenNames)
            .askToolNames(AgentToolCatalog.WRITES)
            .artifactKinds(
                Set.copyOf(
                    com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.CODES))
            .mcpScopes(
                List.of(
                    new com.donts.backend.agent.application.mcp.dto.McpScope(
                        "c", "c", "t", "hash", "g")))
            .skills(List.of())
            .sandboxEnabled(true)
            .executionInputs(files.inputs(fixture.lease))
            .build();
    var capabilityStore =
        mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class);
    when(capabilityStore.find("owner", "task")).thenReturn(Optional.of(snapshot));
    var artifacts = ArtifactFixtures.tools();
    var references = mock(com.donts.backend.agent.application.content.ModelReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var calls = ModelToolCallFixtures.memory();
    var candidateV2 =
        new com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2(
            fixture.candidateTools,
            fixture.documentCandidates,
            references,
            fixture.tasks,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            progress,
            calls);
    var artifactV2 =
        new com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2(
            artifacts,
            references,
            mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
            Schedulers.immediate(),
            progress,
            calls);
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            memory,
            fixture.knowledge,
            fixture.mcp,
            fixture.action,
            fixture.edit,
            fixture.candidateTools,
            artifacts,
            fixture.capture,
            fixture.tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            fixture.tasks,
            Schedulers.immediate(),
            models,
            sandbox,
            capabilityStore,
            candidateV2,
            artifactV2);
    configureModelAndReader(engine);
    if (execute) {
      assertThatThrownBy(() -> engine.execute(fixture.lease, ignored -> {}, () -> true))
          .isInstanceOf(SandboxFailure.class)
          .hasMessage("sandbox_unavailable");
      verify(bridge).open(fixture.lease);
    } else {
      assertThat(engine.execute(fixture.lease, ignored -> {}, () -> true).answer())
          .isEqualTo("直接回答");
      verifyNoInteractions(bridge);
    }
    assertThat(modelCalls.get()).isEqualTo(1);
  }

  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void codeAndApprovalCorrectionsEachGetOneAttempt(boolean approvalFirst) {
    var fixture = new UnifiedHarnessTest();
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(fixture.lease)).thenThrow(new SandboxFailure("sandbox_unavailable"));
    var skills = mock(SandboxSkills.class);
    when(skills.repository(eq(fixture.lease), any()))
        .thenReturn(mock(io.agentscope.core.skill.repository.AgentSkillRepository.class));
    var code = mock(CodeArtifacts.class);
    doThrow(
            new SandboxFailure(
                com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode
                    .CODE_ARTIFACT_INCOMPLETE))
        .doNothing()
        .when(code)
        .requireSettled(fixture.lease);
    var clear =
        new com.donts.backend.agent.application.content.dto.CandidateSettlement("clear", null);
    var pending =
        new com.donts.backend.agent.application.content.dto.CandidateSettlement(
            "needs_approval", "待批准");
    if (approvalFirst) {
      when(fixture.documentCandidates.settlement(fixture.lease)).thenReturn(pending, clear, clear);
    } else {
      when(fixture.documentCandidates.settlement(fixture.lease)).thenReturn(clear, pending, clear);
    }
    var files = mock(WorkspaceFiles.class);
    when(files.inputs(fixture.lease))
        .thenReturn(
            new com.donts.backend.agent.application.sandbox.dto.ExecutionInputs(
                List.of(),
                new com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef(
                    "00000000-0000-4000-8000-000000000001", 3)));
    var sandbox =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            new CodeArtifactTools(code, files, Schedulers.immediate()),
            code,
            mock(SandboxRuns.class),
            skills,
            mock(SandboxRunArchives.class));
    var modelCalls = new java.util.concurrent.atomic.AtomicInteger();
    var models = mock(AgentModelFactory.class);
    when(models.createBound(any()))
        .thenReturn(
            fixture.model(
                (messages, tools) -> {
                  modelCalls.incrementAndGet();
                  return ChatResponse.builder()
                      .content(List.of(TextBlock.builder().text("解释").build()))
                      .finishReason("stop")
                      .build();
                }));
    when(fixture.tasks.fenced(any(), any()))
        .thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    Set<String> frozenNames = new HashSet<>(UnifiedHarnessTest.EXPECTED);
    frozenNames.addAll(AgentToolCatalog.SANDBOX_NAMES);
    frozenNames.remove("load_skill_through_path");
    frozenNames.addAll(
        Set.of(
            "revise_document_candidate",
            "discard_document_candidate",
            "revise_document_artifact",
            "discard_document_artifact",
            "read_execution_result"));
    var snapshot =
        com.donts.backend.agent.application.task.dto.CapabilitySnapshot.builder()
            .toolContractVersion(2)
            .schemaVersion(1)
            .taskId("task")
            .admissionGoalRevision(1)
            .kind(com.donts.backend.agent.domain.task.model.TaskKind.AGENT)
            .toolNames(frozenNames)
            .askToolNames(AgentToolCatalog.WRITES)
            .artifactKinds(
                Set.copyOf(
                    com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.CODES))
            .mcpScopes(
                List.of(
                    new com.donts.backend.agent.application.mcp.dto.McpScope(
                        "c", "c", "t", "hash", "g")))
            .skills(List.of())
            .sandboxEnabled(true)
            .executionInputs(files.inputs(fixture.lease))
            .build();
    var capabilityStore =
        mock(com.donts.backend.agent.application.capability.port.CapabilityStore.class);
    when(capabilityStore.find("owner", "task")).thenReturn(Optional.of(snapshot));
    var artifacts = ArtifactFixtures.tools();
    var references = mock(com.donts.backend.agent.application.content.ModelReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var calls = ModelToolCallFixtures.memory();
    var candidateV2 =
        new com.donts.backend.agent.infrastructure.engine.contentedit.CandidateToolsV2(
            fixture.candidateTools,
            fixture.documentCandidates,
            references,
            fixture.tasks,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            progress,
            calls);
    var artifactV2 =
        new com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactToolsV2(
            artifacts,
            references,
            mock(com.donts.backend.agent.application.content.artifact.DocumentArtifacts.class),
            Schedulers.immediate(),
            progress,
            calls);
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            memory,
            fixture.knowledge,
            fixture.mcp,
            fixture.action,
            fixture.edit,
            fixture.candidateTools,
            artifacts,
            fixture.capture,
            fixture.tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            mock(CompletionReviewer.class),
            new InMemoryAgentStateStore(),
            fixture.tasks,
            Schedulers.immediate(),
            models,
            sandbox,
            capabilityStore,
            candidateV2,
            artifactV2);
    configureModelAndReader(engine);
    assertThat(engine.execute(fixture.lease, ignored -> {}, () -> true).goalSatisfied()).isTrue();
    assertThat(modelCalls.get()).isEqualTo(3);
    verify(fixture.tasks, times(2)).retryAnswer(fixture.lease);
  }

  private void configureModelAndReader(AgentScopeEngine engine) {
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.beginRequest(any(), anyString(), anyBoolean()))
        .thenAnswer(
            invocation ->
                com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
                    .ownerId("owner")
                    .requestId(invocation.getArgument(1))
                    .model(
                        new com.donts.backend.agent.application.model.dto.ModelView(
                            "m", "model", "v", true, "responses"))
                    .options(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .remaining(
                        new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                            600000, 128))
                    .dispatchAllowed(true)
                    .build());
    engine.setModelSelections(selections);
    engine.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    engine.setResultReadTool(
        new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
            mock(com.donts.backend.agent.application.material.ExecutionResults.class),
            Schedulers.immediate()));
  }
}
