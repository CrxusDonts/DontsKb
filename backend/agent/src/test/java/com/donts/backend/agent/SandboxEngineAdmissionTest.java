package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.tool.OpenReferenceToolHandler;
import com.donts.backend.agent.application.execution.tool.SearchReferencesToolHandler;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.nio.file.Path;
import java.util.*;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.scheduler.Schedulers;

class SandboxEngineAdmissionTest {
  private static StreamSink noopSink() {
    return new StreamSink() {
      @Override
      public void accept(String text) {}

      @Override
      public void thinking(String text) {}

      @Override
      public void boundary() {}
    };
  }

  private static AgentScopeEngine createEngine(
      UnifiedHarnessTest fixture,
      PersonalMemoryStore memory,
      AgentModelFactory models,
      SandboxExecution sandbox,
      CandidateToolFixtures candidateTools,
      com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTools artifactTools) {
    var references = mock(com.donts.backend.agent.application.conversation.OpenReference.class);
    var approvals = mock(ApprovalStore.class);
    var dispatcher =
        candidateTools.dispatcher(
            fixture.budgets,
            fixture.history,
            approvals,
            new OpenReferenceToolHandler(references),
            new SearchReferencesToolHandler(references));
    var bridge = new AgentScopeToolBridge(dispatcher, Schedulers.immediate());
    return new AgentScopeEngine(
        memory,
        fixture.knowledge,
        fixture.mcp,
        fixture.action,
        candidateTools.reads(),
        candidateTools.candidates(),
        artifactTools,
        fixture.capture,
        fixture.tavily,
        new ApprovalResumption(approvals),
        new InMemoryAgentStateStore(),
        fixture.fence,
        fixture.budgets,
        fixture.streams,
        fixture.history,
        fixture.materialStore,
        Schedulers.immediate(),
        models,
        sandbox,
        selections(),
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
        null,
        new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
            mock(com.donts.backend.agent.application.material.ExecutionResults.class),
            Schedulers.immediate()),
        null,
        null,
        dispatcher,
        bridge,
        mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
        null,
        null,
        null,
        AgentTracer.noop());
  }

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
    var projector = mock(SandboxSkillProjector.class);
    var files = mock(WorkspaceFiles.class);
    when(files.inputs(fixture.lease))
        .thenReturn(new ExecutionInputs(List.of("00000000-0000-4000-8000-000000000001")));
    var sandbox =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            mock(SandboxRuns.class),
            projector,
            mock(SandboxRunArchives.class),
            null,
            null,
            null,
            null,
            null);
    Set<String> frozenNames = new HashSet<>(UnifiedHarnessTest.EXPECTED);
    frozenNames.add(com.donts.backend.agent.domain.task.model.AgentToolNames.REQUEST_MCP_ACCESS);
    frozenNames.addAll(AgentToolNames.SANDBOX_NAMES);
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
    when(models.createBound(any(), any()))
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
    var memory = mock(PersonalMemoryStore.class);
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(frozenNames)
            .askToolNames(AgentToolNames.WRITES)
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
    RunInput input = fixture.runInput(snapshot);
    var references = mock(com.donts.backend.agent.application.content.ModelReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var calls = ModelToolCallFixtures.memory();
    var candidateTools =
        new CandidateToolFixtures(
            fixture.readTools,
            fixture.documentCandidates,
            references,
            fixture.fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            progress,
            calls);
    var engine =
        createEngine(fixture, memory, models, sandbox, candidateTools, ArtifactFixtures.tools());
    if (execute) {
      assertThatThrownBy(
              () ->
                  engine.execute(
                      input, noopSink(), () -> true, CurrentEngineFixtures.completeDelivery()))
          .isInstanceOf(SandboxFailure.class)
          .hasMessage("sandbox_unavailable");
      verify(bridge).open(fixture.lease);
    } else {
      EngineRunResult result =
          engine.execute(input, noopSink(), () -> true, CurrentEngineFixtures.completeDelivery());
      assertThat(((EngineRunResult.Completed) result).candidateAnswer()).isEqualTo("直接回答");
      verifyNoInteractions(bridge);
    }
    assertThat(modelCalls.get()).isEqualTo(1);
  }

  @Test
  void approvalCorrectionGetsOneAttempt() {
    var fixture = new UnifiedHarnessTest();
    var bridge = mock(E2bSessionBridge.class);
    when(bridge.open(fixture.lease)).thenThrow(new SandboxFailure("sandbox_unavailable"));
    var files = mock(WorkspaceFiles.class);
    when(files.inputs(fixture.lease))
        .thenReturn(new ExecutionInputs(List.of("00000000-0000-4000-8000-000000000001")));
    var sandbox =
        new SandboxExecution(
            bridge,
            files,
            mock(WorkspaceCheckpoints.class),
            mock(SandboxRuns.class),
            mock(SandboxSkillProjector.class),
            mock(SandboxRunArchives.class),
            null,
            null,
            null,
            null,
            null);
    var modelCalls = new java.util.concurrent.atomic.AtomicInteger();
    var models = mock(AgentModelFactory.class);
    when(models.createBound(any(), any()))
        .thenReturn(
            fixture.model(
                (messages, tools) -> {
                  modelCalls.incrementAndGet();
                  return ChatResponse.builder()
                      .content(List.of(TextBlock.builder().text("解释").build()))
                      .finishReason("stop")
                      .build();
                }));
    var memory = mock(PersonalMemoryStore.class);
    Set<String> frozenNames = new HashSet<>(UnifiedHarnessTest.EXPECTED);
    frozenNames.add(com.donts.backend.agent.domain.task.model.AgentToolNames.REQUEST_MCP_ACCESS);
    frozenNames.addAll(AgentToolNames.SANDBOX_NAMES);
    frozenNames.addAll(
        Set.of(
            "revise_document_candidate",
            "discard_document_candidate",
            "revise_document_artifact",
            "discard_document_artifact",
            "read_execution_result"));
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(frozenNames)
            .askToolNames(AgentToolNames.WRITES)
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
    RunInput input = fixture.runInput(snapshot);
    var references = mock(com.donts.backend.agent.application.content.ModelReferences.class);
    var progress = mock(com.donts.backend.agent.application.task.CorrectionProgress.class);
    var calls = ModelToolCallFixtures.memory();
    var candidateTools =
        new CandidateToolFixtures(
            fixture.readTools,
            fixture.documentCandidates,
            references,
            fixture.fence,
            Schedulers.immediate(),
            mock(
                com.donts.backend.agent.application.content.artifact.ModelArtifactReferences.class),
            progress,
            calls);
    var engine =
        createEngine(fixture, memory, models, sandbox, candidateTools, ArtifactFixtures.tools());
    var checks = new java.util.concurrent.atomic.AtomicInteger();
    Function<String, DeliveryProgress> deliveryCheck =
        answer ->
            checks.getAndIncrement() == 0
                ? new DeliveryProgress(DeliveryVerdict.NEEDS_WORK, "请提交候选批准。", null, false)
                : new DeliveryProgress(DeliveryVerdict.COMPLETE, null, null, false);
    EngineRunResult result = engine.execute(input, noopSink(), () -> true, deliveryCheck);
    assertThat(result).isInstanceOf(EngineRunResult.Completed.class);
    assertThat(modelCalls.get()).isEqualTo(2);
    verify(fixture.streams, times(1)).retryAnswer(fixture.lease);
  }

  private static com.donts.backend.agent.application.model.TaskModelSelections selections() {
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.beginRequest(
            org.mockito.ArgumentMatchers.any(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyBoolean()))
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
    return selections;
  }
}
