package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactManifest;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.FencedTaskMaterials;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.CodeArtifactTools;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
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
  private final ExecutionLease lease =
      ExecutionLease.builder()
          .runId("run")
          .taskId("task")
          .conversationId("conversation")
          .ownerId("owner")
          .sessionDigest("digest")
          .fencing(1)
          .goal("目标")
          .goalRevision(1)
          .modelId("m")
          .modelVersion("v")
          .history(HistoryWindow.freeze(List.of()))
          .kind(TaskKind.AGENT)
          .policy(
              com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                  .ownerId("owner")
                  .taskId("task")
                  .budgetEpoch(1)
                  .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                  .modelId("m")
                  .modelVersion("v")
                  .initialOptions(
                      com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                          .defaults())
                  .build())
          .previousOutput("")
          .build();

  @Test
  void manifestTraversesModelToolLoopAndLegacyStringStillReplays() {
    CodeArtifacts code = mock(CodeArtifacts.class);
    CodeArtifactTools tools =
        new CodeArtifactTools(code, mock(WorkspaceFiles.class), Schedulers.immediate());
    ManagedSandbox sandbox = mock(ManagedSandbox.class);
    Map<String, Object> manifest =
        Map.of(
            "title",
            "demo",
            "entrypoint",
            "main.py",
            "runtime",
            "python",
            "files",
            List.of(
                Map.of("role", "source", "relativePath", "main.py", "workspacePath", "main.py"),
                Map.of(
                    "role",
                    "environment",
                    "relativePath",
                    "requirements.txt",
                    "workspacePath",
                    "requirements.txt")));
    Toolkit toolkit = tools.attachV2(new Toolkit(), lease, sandbox, () -> true, ignored -> {});
    Map<String, Object> input = Map.of("manifest", manifest);
    assertThat(run(toolkit, call("prepare_code_artifact", input), Set.of()))
        .anyMatch(AgentResultEvent.class::isInstance);
    assertThat(workspace.resolve("owner/agents/contract/sessions/run.jsonl")).isRegularFile();
    verify(code, times(1)).reserve(eq(lease), any(CodeArtifactManifest.class), eq("call"), eq(0));
  }

  @Test
  void queryObjectTraversesHarnessAndLegacyJsonReplays() {
    McpConnectionStore connections = mock(McpConnectionStore.class);
    McpGateway gateway = mock(McpGateway.class);
    FencedTaskMaterials fence = mock(FencedTaskMaterials.class);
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
    when(fence.material(eq(lease), anyString())).thenReturn(Optional.empty());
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
                        && "result".equals(card.summary()))))
        .thenReturn(saved);
    McpTools tools = new McpTools(connections, gateway, fence, materials, Schedulers.immediate());
    Map<String, Object> args = Map.of("nested", Map.of("flag", true));
    Toolkit toolkit = tools.toolkit(lease);
    Map<String, Object> input = Map.of("connectionId", "c", "tool", "read", "args", args);
    assertThat(run(toolkit, call(McpTools.QUERY, input), Set.of()))
        .anyMatch(AgentResultEvent.class::isInstance);
    org.mockito.ArgumentCaptor<ToolCallParam> captured =
        org.mockito.ArgumentCaptor.forClass(ToolCallParam.class);
    verify(gateway, times(1)).query(eq(connection), any(), captured.capture(), any());
    assertThat(captured.getAllValues())
        .allSatisfy(param -> assertThat(param.getInput()).isEqualTo(args));
    verify(connections, times(1)).begin(eq(lease), eq("call"), eq("c"), eq("read"), anyString());
  }

  @Test
  void nativeActionObjectSurvivesAskAndLegacyProposalReplays() {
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
        Map.of("resourceId", "r", "baseRevision", 2, "nested", Map.of("flag", true));
    when(gateway.actionContent(connection, "write", args)).thenReturn(content);
    McpActionTools tools =
        new McpActionTools(connections, gateway, fence, approvals, Schedulers.immediate());
    Toolkit toolkit = tools.toolkit(lease);
    Map<String, Object> input = Map.of("connectionId", "c", "tool", "write", "args", args);
    List<?> events =
        run(toolkit, call(McpActionTools.PREPARE, input), Set.of(McpActionTools.PREPARE));
    RequireUserConfirmEvent ask =
        (RequireUserConfirmEvent)
            events.stream()
                .filter(RequireUserConfirmEvent.class::isInstance)
                .findFirst()
                .orElseThrow();
    ToolUseBlock frozen = ask.getToolCalls().getFirst();
    assertThat(frozen.getInput()).isEqualTo(input);
    tools.prepare(lease, frozen);
    verify(gateway, times(1)).actionContent(connection, "write", args);
    verify(approvals, times(1)).prepareAction(lease, "call", content);
  }

  @Test
  void legacyQueryFieldIsNotAccepted() {
    var tools =
        new McpTools(
            mock(McpConnectionStore.class),
            mock(McpGateway.class),
            mock(FencedTaskMaterials.class),
            mock(KnowledgeMaterials.class),
            Schedulers.immediate());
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
            Schedulers.immediate());
    assertThat(tools.toolkit(lease).getTool(McpActionTools.PREPARE).getParameters().toString())
        .doesNotContain("argsJson");
  }

  @Test
  void legacyManifestFieldIsNotAccepted() {
    var tools =
        new CodeArtifactTools(
            mock(CodeArtifacts.class), mock(WorkspaceFiles.class), Schedulers.immediate());
    var toolkit =
        tools.attachV2(new Toolkit(), lease, mock(ManagedSandbox.class), () -> true, ignored -> {});
    assertThat(toolkit.getTool("prepare_code_artifact").getParameters().toString())
        .doesNotContain("manifestJson");
  }

  @Test
  void retiredFieldsCannotReachMcpOrSandboxEvenWhenCurrentObjectsAreAlsoPresent() {
    var connections = mock(McpConnectionStore.class);
    var gateway = mock(McpGateway.class);
    var approvals = mock(ApprovalService.class);
    var reads =
        new McpTools(
            connections,
            gateway,
            mock(FencedTaskMaterials.class),
            mock(KnowledgeMaterials.class),
            Schedulers.immediate());
    var actions =
        new McpActionTools(
            connections, gateway, mock(TaskFence.class), approvals, Schedulers.immediate());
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
    var code = mock(CodeArtifacts.class);
    var sandbox = mock(ManagedSandbox.class);
    var codeTools = new CodeArtifactTools(code, mock(WorkspaceFiles.class), Schedulers.immediate());
    var input = Map.<String, Object>of("manifest", Map.of(), "manifestJson", "{}");
    var use = call("prepare_code_artifact", input);
    var output =
        codeTools
            .attachV2(new Toolkit(), lease, sandbox, () -> true, ignored -> {})
            .getTool("prepare_code_artifact")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(output.getState()).isEqualTo(ToolResultState.ERROR);
    verifyNoInteractions(gateway, connections, approvals, code);
    verify(sandbox, never()).materialize();
  }

  private ToolUseBlock call(String name, Map<String, Object> input) {
    return ToolUseBlock.builder()
        .id("call")
        .name(name)
        .content(JsonUtils.toJson(input))
        .input(input)
        .build();
  }

  private List<?> run(Toolkit toolkit, ToolUseBlock call, Set<String> asks) {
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
    TaskStore tasks = mock(TaskStore.class);
    when(tasks.remaining(lease))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 128));
    TaskExecutionMiddleware middleware =
        new TaskExecutionMiddleware(
            tasks, lease, () -> true, Schedulers.immediate(), mock(PersonalMemoryStore.class));
    var harness =
        call.getName().equals("prepare_code_artifact")
            ? io.agentscope.harness.agent.HarnessAgent.builder()
                .name("contract")
                .agentId("contract")
                .workspace(workspace)
                .model(model)
                .stateStore(new InMemoryAgentStateStore())
                .toolkit(toolkit)
                .disableFilesystemTools()
                .disableShellTool()
                .build()
            : HarnessFactory.agent(
                model,
                new InMemoryAgentStateStore(),
                toolkit,
                middleware,
                Set.copyOf(toolkit.getToolNames()),
                asks);
    try (harness) {
      return harness
          .streamEvents("目标", RuntimeContext.builder().userId("owner").sessionId("run").build())
          .collectList()
          .block(Duration.ofSeconds(10));
    }
  }
}
