package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.application.mcp.McpBusinessAccess;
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
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class StructuredToolHarnessTest {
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
  void queryObjectTraversesHarnessViaUnifiedMcpCall() {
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
    MaterialContent saved =
        new MaterialContent(MaterialView.builder().id("m1").title("read").build(), "result", null);
    when(materials.external(
            eq(lease),
            anyString(),
            anyString(),
            anyString(),
            eq("result"),
            argThat(
                card ->
                    card != null
                        && card.kind() == MaterialCardKind.MCP
                        && "GitHub MCP · read".equals(card.subtitle())
                        && "result".equals(card.summary())),
            any(Runnable.class)))
        .thenAnswer(
            inv -> {
              inv.getArgument(6, Runnable.class).run();
              return saved;
            });
    McpCallToolHandler handler =
        new McpCallToolHandler(
            connections,
            gateway,
            fence,
            materialStore,
            materials,
            mock(ApprovalService.class),
            mock(McpBusinessAccess.class),
            mock(McpAccessRequests.class),
            Schedulers.immediate());
    Map<String, Object> args = Map.of("nested", Map.of("flag", true));
    Toolkit toolkit = handler.toolkit(lease, ApprovalMode.DEFAULT, null);
    Map<String, Object> input =
        Map.of("mode", "query", "connectionId", "c", "toolName", "read", "arguments", args);
    assertThat(run(toolkit, call(AgentToolNames.MCP_CALL, input)))
        .anyMatch(AgentResultEvent.class::isInstance);
    ArgumentCaptor<ToolCallParam> captured = ArgumentCaptor.forClass(ToolCallParam.class);
    verify(gateway, times(1)).query(eq(connection), any(), captured.capture(), any());
    assertThat(captured.getAllValues())
        .allSatisfy(param -> assertThat(param.getInput()).isEqualTo(args));
    verify(connections, times(1)).begin(eq(lease), eq("call"), eq("c"), eq("read"), anyString());
  }

  @Test
  void nativeActionObjectSuspendsAndFreezesProposal() {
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
    McpCallToolHandler handler =
        new McpCallToolHandler(
            connections,
            gateway,
            fence,
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            approvals,
            mock(McpBusinessAccess.class),
            mock(McpAccessRequests.class),
            Schedulers.immediate());
    Toolkit toolkit = handler.toolkit(lease, ApprovalMode.DEFAULT, null);
    Map<String, Object> input =
        Map.of("mode", "action", "connectionId", "c", "toolName", "write", "arguments", args);
    List<?> events = run(toolkit, call(AgentToolNames.MCP_CALL, input));
    RequireExternalExecutionEvent ext =
        (RequireExternalExecutionEvent)
            events.stream()
                .filter(RequireExternalExecutionEvent.class::isInstance)
                .findFirst()
                .orElseThrow();
    ToolUseBlock frozen = ext.getToolCalls().getFirst();
    assertThat(frozen.getInput()).isEqualTo(input);
    verify(gateway, times(1)).actionContent(connection, "write", args);
    verify(approvals, times(1)).prepareAction(lease, "call", content);
  }

  @Test
  void retiredFieldsCannotReachMcpCall() {
    var connections = mock(McpConnectionStore.class);
    var gateway = mock(McpGateway.class);
    var approvals = mock(ApprovalService.class);
    McpCallToolHandler handler =
        new McpCallToolHandler(
            connections,
            gateway,
            mock(TaskFence.class),
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            approvals,
            mock(McpBusinessAccess.class),
            mock(McpAccessRequests.class),
            Schedulers.immediate());
    assertThat(
            handler
                .toolkit(lease, ApprovalMode.DEFAULT, null)
                .getTool(AgentToolNames.MCP_CALL)
                .getParameters()
                .toString())
        .doesNotContain("argsJson");

    var query =
        Map.<String, Object>of(
            "mode",
            "query",
            "connectionId",
            "c",
            "toolName",
            "read",
            "arguments",
            Map.of(),
            "argsJson",
            "{}");
    var queryCall = call(AgentToolNames.MCP_CALL, query);
    assertThatThrownBy(
            () ->
                handler
                    .toolkit(lease, ApprovalMode.DEFAULT, null)
                    .getTool(AgentToolNames.MCP_CALL)
                    .callAsync(ToolCallParam.builder().toolUseBlock(queryCall).input(query).build())
                    .block())
        .isInstanceOf(BusinessException.class);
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
    names.addAll(AgentToolNames.MCP_NAMES);
    Set<String> asks = AgentToolNames.approvalsFor(names);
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
