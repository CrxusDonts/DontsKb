package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Function;
import reactor.core.scheduler.Schedulers;

final class CurrentEngineFixtures {
  private CurrentEngineFixtures() {}

  static CapabilitySnapshot snapshot(RunLease lease, boolean sandbox, boolean tavily) {
    Set<String> names = new HashSet<>(AgentToolNames.CORE_NAMES);
    names.removeAll(
        Set.of(
            "prepare_document_artifact",
            "inspect_document_artifact",
            "list_connection_tools",
            "query_connection",
            "list_connection_actions",
            "prepare_connection_action"));
    names.addAll(
        Set.of("revise_document_candidate", "discard_document_candidate", "read_execution_result"));
    if (tavily) names.addAll(com.donts.backend.agent.application.tavily.dto.TavilyOperation.NAMES);
    if (sandbox) {
      names.addAll(AgentToolNames.SANDBOX_NAMES);
      names.remove("load_skill_through_path");
    }
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolNames.WRITES);
    return CapabilitySnapshot.builder()
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .taskId(lease.taskId())
        .admissionGoalRevision(1)
        .toolNames(names)
        .askToolNames(asks)
        .artifactKinds(Set.of())
        .mcpScopes(List.of())
        .skills(List.of())
        .sandboxEnabled(sandbox)
        .executionInputs(com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
        .build();
  }

  static CapabilityStore capabilities(RunLease lease, boolean sandbox, boolean tavily) {
    var snapshot = snapshot(lease, sandbox, tavily);
    var store = mock(CapabilityStore.class);
    when(store.find(lease.ownerId(), lease.taskId())).thenReturn(Optional.of(snapshot));
    return store;
  }

  static ExecutionPolicySnapshot policy(RunLease lease) {
    return ExecutionPolicySnapshot.builder()
        .ownerId(lease.ownerId())
        .taskId(lease.taskId())
        .budgetEpoch(1)
        .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
        .modelId("model")
        .modelVersion("v")
        .initialOptions(
            com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
        .build();
  }

  static RunInput runInput(RunLease lease, String goal, CapabilitySnapshot snapshot) {
    return RunInput.builder()
        .lease(lease)
        .goal(goal)
        .modelId("model")
        .modelVersion("v")
        .policy(policy(lease))
        .capabilities(snapshot)
        .build();
  }

  static Function<String, DeliveryProgress> completeDelivery() {
    return answer -> new DeliveryProgress(DeliveryVerdict.COMPLETE, null, null, false);
  }

  static ToolDispatcher emptyDispatcher() {
    var dispatcher = mock(ToolDispatcher.class);
    when(dispatcher.registeredNames()).thenReturn(Set.of());
    when(dispatcher.handlersFor(any())).thenReturn(List.of());
    return dispatcher;
  }

  static AgentScopeToolBridge emptyBridge() {
    return new AgentScopeToolBridge(emptyDispatcher(), Schedulers.immediate());
  }

  static com.donts.backend.agent.application.model.TaskModelSelections selections(RunLease lease) {
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    when(selections.beginRequest(eq(lease), anyString(), anyBoolean()))
        .thenAnswer(
            i ->
                com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
                    .requestId(i.getArgument(1))
                    .ownerId(lease.ownerId())
                    .model(
                        new com.donts.backend.agent.application.model.dto.ModelView(
                            "m", "model", "v", true, "responses"))
                    .options(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .remaining(new ExecutionBudgetRemaining(600000, 128))
                    .dispatchAllowed(true)
                    .build());
    return selections;
  }

  static com.donts.backend.agent.infrastructure.execution.task.AgentModelGate gate() {
    return new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate();
  }

  static com.donts.backend.agent.infrastructure.engine.context.ResultReadTool resultReader() {
    return new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
        mock(com.donts.backend.agent.application.material.ExecutionResults.class),
        Schedulers.immediate());
  }

  static Toolkit core(RunLease lease, boolean tavily) {
    var snapshot = snapshot(lease, false, tavily);
    Toolkit toolkit = new Toolkit();
    Set<String> names = new HashSet<>(snapshot.toolNames());
    names.remove("read_execution_result");
    names.removeAll(com.donts.backend.agent.application.tavily.dto.TavilyOperation.NAMES);
    for (String name : names)
      toolkit.registerTool(
          new SchemaOnlyTool(name, "fixture", Map.of("type", "object", "properties", Map.of())));
    return toolkit;
  }

  static DocumentReadTools documentReads(RunLease lease) {
    var reads = mock(DocumentReadTools.class);
    when(reads.toolkit(eq(lease), any())).thenReturn(new Toolkit());
    return reads;
  }

  static DocumentCandidates documentCandidates() {
    return mock(DocumentCandidates.class);
  }

  static ArtifactTools artifact(RunLease lease) {
    var artifact = mock(ArtifactTools.class);
    when(artifact.toolkit(eq(lease), any(), any())).thenReturn(new Toolkit());
    when(artifact.toolkit(eq(lease), any(), any(), any())).thenReturn(new Toolkit());
    return artifact;
  }

  static McpTools mcp(RunLease lease) {
    var mcp = mock(McpTools.class);
    when(mcp.toolkit(lease)).thenReturn(new Toolkit());
    return mcp;
  }

  static McpActionTools action(RunLease lease) {
    var action = mock(McpActionTools.class);
    when(action.toolkit(lease)).thenReturn(new Toolkit());
    return action;
  }
}
