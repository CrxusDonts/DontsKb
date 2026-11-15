package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import io.agentscope.core.tool.*;
import java.util.*;
import reactor.core.scheduler.Schedulers;

final class CurrentEngineFixtures {
  private CurrentEngineFixtures() {}

  static CapabilityStore capabilities(ExecutionLease lease, boolean sandbox, boolean tavily) {
    Set<String> names = new HashSet<>(AgentToolCatalog.CORE_NAMES);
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
      names.addAll(AgentToolCatalog.SANDBOX_NAMES);
      names.remove("load_skill_through_path");
    }
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolCatalog.WRITES);
    var snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(1)
            .toolContractVersion(2)
            .taskId(lease.taskId())
            .admissionGoalRevision(1)
            .kind(TaskKind.AGENT)
            .toolNames(names)
            .askToolNames(asks)
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(sandbox)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    var store = mock(CapabilityStore.class);
    when(store.find(lease.ownerId(), lease.taskId())).thenReturn(Optional.of(snapshot));
    return store;
  }

  static void model(AgentScopeEngine engine, ExecutionLease lease) {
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
    engine.setModelSelections(selections);
    engine.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    engine.setResultReadTool(
        new com.donts.backend.agent.infrastructure.engine.context.ResultReadTool(
            mock(com.donts.backend.agent.application.material.ExecutionResults.class),
            Schedulers.immediate()));
  }

  static Toolkit core(ExecutionLease lease, boolean tavily) {
    var snapshot =
        capabilities(lease, false, tavily).find(lease.ownerId(), lease.taskId()).orElseThrow();
    Toolkit toolkit = new Toolkit();
    Set<String> names = new HashSet<>(snapshot.toolNames());
    names.remove("read_execution_result");
    names.removeAll(com.donts.backend.agent.application.tavily.dto.TavilyOperation.NAMES);
    for (String name : names)
      toolkit.registerTool(
          new SchemaOnlyTool(name, "fixture", Map.of("type", "object", "properties", Map.of())));
    return toolkit;
  }

  static CandidateToolsV2 candidate(ExecutionLease lease) {
    var candidate = mock(CandidateToolsV2.class);
    when(candidate.toolkit(eq(lease), any())).thenReturn(new Toolkit());
    return candidate;
  }

  static ArtifactToolsV2 artifact(ExecutionLease lease) {
    var artifact = mock(ArtifactToolsV2.class);
    when(artifact.toolkit(eq(lease), any(), any())).thenReturn(new Toolkit());
    return artifact;
  }

  static McpTools mcp(ExecutionLease lease) {
    var mcp = mock(McpTools.class);
    when(mcp.toolkitV2(lease)).thenReturn(new Toolkit());
    return mcp;
  }

  static McpActionTools action(ExecutionLease lease) {
    var action = mock(McpActionTools.class);
    when(action.toolkitV2(lease)).thenReturn(new Toolkit());
    return action;
  }
}
