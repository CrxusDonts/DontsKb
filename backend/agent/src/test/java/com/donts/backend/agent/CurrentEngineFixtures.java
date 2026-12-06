package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.capture.CreateCaptureTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import com.donts.backend.agent.infrastructure.engine.mcp.*;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Function;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

final class CurrentEngineFixtures {
  private CurrentEngineFixtures() {}

  static CapabilitySnapshot snapshot(RunLease lease, boolean sandbox, boolean tavily) {
    Set<String> names = new HashSet<>(AgentToolNames.MANDATORY_CORE_NAMES);
    if (tavily) {
      names.addAll(AgentToolNames.WEB_NAMES);
    }
    if (sandbox) {
      names.addAll(AgentToolNames.SANDBOX_NAMES);
    }
    Set<String> asks = AgentToolNames.approvalsFor(names);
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

  static Toolkit core(RunLease lease, boolean tavily) {
    var snapshot = snapshot(lease, false, tavily);
    Toolkit toolkit = new Toolkit();
    Set<String> names = new HashSet<>(snapshot.toolNames());
    names.removeAll(AgentToolNames.WEB_NAMES);
    for (String name : names) {
      ToolBase.Builder def =
          ToolBase.builder()
              .name(name)
              .description("fixture")
              .inputSchema(Map.of("type", "object", "properties", Map.of()));
      toolkit.registerTool(
          new ToolBase(def) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
              return Mono.just(ToolResultBlock.text("{}"));
            }
          });
    }
    return toolkit;
  }

  static DocumentAuthoringTools documentAuthoringTools(RunLease lease) {
    var tools = mock(DocumentAuthoringTools.class);
    when(tools.toolkit(eq(lease), any(), any(), any(), any())).thenReturn(new Toolkit());
    when(tools.toolkit(eq(lease), any(), any(), any(), any(), any())).thenReturn(new Toolkit());
    when(tools.readOnlyToolkit(eq(lease), any())).thenReturn(new Toolkit());
    when(tools.readOnlyToolkit(eq(lease), any(), any())).thenReturn(new Toolkit());
    return tools;
  }

  static DiagramRenderTool diagramRenderTool(RunLease lease) {
    var tool = mock(DiagramRenderTool.class);
    when(tool.toolkit(eq(lease), any(), any(), any())).thenReturn(new Toolkit());
    return tool;
  }

  static CreateCaptureTool createCaptureTool(RunLease lease) {
    var tool = mock(CreateCaptureTool.class);
    when(tool.toolkit(eq(lease), any())).thenReturn(new Toolkit());
    return tool;
  }

  static McpDiscoverToolHandler mcpDiscover(RunLease lease) {
    var mcp = mock(McpDiscoverToolHandler.class);
    when(mcp.toolkit(lease)).thenReturn(new Toolkit());
    return mcp;
  }

  static McpCallToolHandler mcpCall(RunLease lease) {
    var call = mock(McpCallToolHandler.class);
    when(call.toolkit(eq(lease), any(), any())).thenReturn(new Toolkit());
    return call;
  }
}
