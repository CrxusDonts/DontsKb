package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class StructuredToolHarnessTest {
  @TempDir Path workspace;
  private final RunLease lease =
      RunLease.builder()
          .runId("run")
          .taskId("task")
          .conversationId("conversation")
          .ownerId("owner")
          .sessionDigest("digest")
          .fencing(1)
          .goalRevision(1)
          .build();
  private final ExecutionPolicySnapshot policy =
      ExecutionPolicySnapshot.builder()
          .ownerId("owner")
          .taskId("task")
          .budgetEpoch(1)
          .limits(ExecutionLimits.defaults())
          .modelId("m")
          .modelVersion("v")
          .initialOptions(ModelExecutionOptions.defaults())
          .build();

  @Test
  void queryObjectTraversesHarnessAndLegacyJsonReplays() {
    McpConnectionStore connections = mock(McpConnectionStore.class);
    McpGateway gateway = mock(McpGateway.class);
    TaskFence fence = mock(TaskFence.class);
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
    KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
    when(fence.fenced(eq(lease), any()))
        .thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    McpConnectionData connection =
        McpConnectionData.builder()
            .id("c")
            .name("GitHub MCP")
            .catalog(
                "[{\"name\":\"read\",\"description\":\"read\",\"risk\":\"read\",\"readOnlyHint\":true,\"inputSchema\":{\"type\":\"object\"}}]")
            .build();
    when(connections.resolve(lease, "c", "read")).thenReturn(connection);
    when(materialStore.material(eq(lease), anyString())).thenReturn(Optional.empty());
    when(gateway.query(eq(connection), any(), any(), any())).thenReturn("result");
    MaterialContent saved = new MaterialContent(mock(MaterialView.class), "result", null);
    when(materials.external(
            eq(lease),
            anyString(),
            anyString(),
            anyString(),
            eq("result"),
            argThat(
                card ->
                    card != null
                        && card.kind()
                            == com.donts.backend.agent.application.material.dto.MaterialCardKind.MCP
                        && "GitHub MCP · read".equals(card.subtitle())
                        && "result".equals(card.summary())),
            any(Runnable.class)))
        .thenAnswer(
            inv -> {
              inv.getArgument(6, Runnable.class).run();
              return saved;
            });
    McpTools tools =
        new McpTools(
            connections,
            gateway,
            fence,
            materialStore,
            materials,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class));
    Map<String, Object> args = Map.of("nested", Map.of("flag", true));
    Toolkit toolkit = tools.toolkit(lease);
    Map<String, Object> input = Map.of("connectionId", "c", "tool", "read", "args", args);
    assertThat(run(toolkit, call(McpTools.QUERY, input)))
        .anyMatch(AgentResultEvent.class::isInstance);
    org.mockito.ArgumentCaptor<ToolCallParam> captured =
        org.mockito.ArgumentCaptor.forClass(ToolCallParam.class);
    verify(gateway, times(1)).query(eq(connection), any(), captured.capture(), any());
    assertThat(captured.getAllValues())
        .allSatisfy(param -> assertThat(param.getInput()).isEqualTo(args));
    verify(connections, times(1)).begin(eq(lease), eq("call"), eq("c"), eq("read"), anyString());
  }

  @Test
  void nativeActionObjectSurvivesAskAndProposalReplays() {
    McpConnectionStore connections = mock(McpConnectionStore.class);
    McpGateway gateway = mock(McpGateway.class);
    TaskFence fence = mock(TaskFence.class);
    ApprovalService approvals = mock(ApprovalService.class);
    when(fence.fenced(eq(lease), any()))
        .thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    McpConnectionData connection = mock(McpConnectionData.class);
    McpActionContent content = mock(McpActionContent.class);
    when(connections.resolveAction(lease, "c", "write")).thenReturn(connection);
    Map<String, Object> args =
        Map.of("owner", "org", "repository", "fixture", "nested", Map.of("flag", true));
    when(gateway.actionContent(connection, "write", args)).thenReturn(content);
    McpActionTools tools =
        new McpActionTools(
            connections,
            gateway,
            fence,
            approvals,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpAccessRequests.class));
    Toolkit toolkit = tools.toolkit(lease);
    Map<String, Object> input = Map.of("connectionId", "c", "tool", "write", "args", args);
    List<?> events = run(toolkit, call(McpActionTools.PREPARE, input));
    io.agentscope.core.event.RequireExternalExecutionEvent ext =
        (io.agentscope.core.event.RequireExternalExecutionEvent)
            events.stream()
                .filter(io.agentscope.core.event.RequireExternalExecutionEvent.class::isInstance)
                .findFirst()
                .orElseThrow();
    ToolUseBlock frozen = ext.getToolCalls().getFirst();
    assertThat(frozen.getInput()).isEqualTo(input);
    verify(gateway, times(1)).actionContent(connection, "write", args);
    verify(approvals, times(1)).prepareAction(lease, "call", content);
  }

  @Test
  void legacyQueryFieldIsNotAccepted() {
    var tools =
        new McpTools(
            mock(McpConnectionStore.class),
            mock(McpGateway.class),
            mock(TaskFence.class),
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class));
    assertThat(tools.toolkit(lease).getTool(McpTools.QUERY).getParameters().toString())
        .doesNotContain("argsJson");
  }

  @Test
  void legacyActionFieldIsNotAccepted() {
    var tools =
        new McpActionTools(
            mock(McpConnectionStore.class),
            mock(McpGateway.class),
            mock(TaskFence.class),
            mock(ApprovalService.class),
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpAccessRequests.class));
    assertThat(tools.toolkit(lease).getTool(McpActionTools.PREPARE).getParameters().toString())
        .doesNotContain("argsJson");
  }

  @Test
  void retiredFieldsCannotReachMcpEvenWhenCurrentObjectsAreAlsoPresent() {
    var connections = mock(McpConnectionStore.class);
    var gateway = mock(McpGateway.class);
    var approvals = mock(ApprovalService.class);
    var reads =
        new McpTools(
            connections,
            gateway,
            mock(TaskFence.class),
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class));
    var actions =
        new McpActionTools(
            connections,
            gateway,
            mock(TaskFence.class),
            approvals,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpAccessRequests.class));
    var query =
        Map.<String, Object>of(
            "connectionId", "c", "tool", "read", "args", Map.of(), "argsJson", "{}");
    var queryCall = call(McpTools.QUERY, query);
    assertThatThrownBy(
            () ->
                reads
                    .toolkit(lease)
                    .getTool(McpTools.QUERY)
                    .callAsync(ToolCallParam.builder().toolUseBlock(queryCall).input(query).build())
                    .block())
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    var action =
        Map.<String, Object>of(
            "connectionId", "c", "tool", "write", "args", Map.of(), "argsJson", "{}");
    assertThatThrownBy(() -> actions.prepare(lease, call(McpActionTools.PREPARE, action)))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verifyNoInteractions(gateway, connections, approvals);
  }

  private ToolUseBlock call(String name, Map<String, Object> input) {
    return ToolUseBlock.builder()
        .id("call")
        .name(name)
        .content(JsonUtils.toJson(input))
        .input(input)
        .build();
  }

  private List<?> run(Toolkit toolkit, ToolUseBlock call) {
    AtomicInteger calls = new AtomicInteger();
    Model model =
        new Model() {
          public String getModelName() {
            return "local-contract";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> schemas, GenerateOptions options) {
            assertThat(schemas).extracting(ToolSchema::getName).contains(call.getName());
            return Flux.just(
                calls.getAndIncrement() == 0
                    ? ChatResponse.builder()
                        .content(List.of(call))
                        .finishReason("tool_calls")
                        .build()
                    : ChatResponse.builder()
                        .content(List.of(TextBlock.builder().text("完成").build()))
                        .finishReason("stop")
                        .build());
          }
        };
    CapabilitySnapshot base = CurrentEngineFixtures.snapshot(lease, false, false);
    Set<String> names = new HashSet<>(base.toolNames());
    names.addAll(toolkit.getToolNames());
    if (names.contains(McpActionTools.REQUEST_ACCESS)) {
      names.addAll(Set.of(McpTools.LIST, McpTools.QUERY));
    }
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolNames.WRITES);
    CapabilitySnapshot snapshot =
        base.toBuilder()
            .toolNames(names)
            .askToolNames(asks)
            .mcpScopes(List.of(mock(McpScope.class)))
            .build();
    for (String name : snapshot.toolNames()) {
      if (!toolkit.getToolNames().contains(name)) {
        toolkit.registerTool(
            new SchemaOnlyTool(name, "fixture", Map.of("type", "object", "properties", Map.of())));
      }
    }
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    TaskExecutionMiddleware middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var harness =
        HarnessFactory.agent(model, new InMemoryAgentStateStore(), toolkit, middleware, snapshot);
    try (harness) {
      return harness
          .streamEvents("目标", RuntimeContext.builder().userId("owner").sessionId("run").build())
          .collectList()
          .block(Duration.ofSeconds(10));
    }
  }
}
