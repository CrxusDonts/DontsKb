package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactManifest;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.sandbox.CodeArtifactTools;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.lang.reflect.Method;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.scheduler.Schedulers;

class StructuredToolInputTest {
  @Test
  void schemasExposeCurrentObjects() throws Exception {
    McpTools reads = new McpTools(null, null, null, null, null);
    McpActionTools actions = new McpActionTools(null, null, null, null, null);
    ExecutionLease lease = mock(ExecutionLease.class);
    Method read = McpTools.class.getMethod("toolkit", ExecutionLease.class);
    Method action = McpActionTools.class.getMethod("toolkit", ExecutionLease.class);
    Toolkit readToolkit = (Toolkit) read.invoke(reads, lease);
    Toolkit actionToolkit = (Toolkit) action.invoke(actions, lease);
    assertThat(property(readToolkit, McpTools.QUERY, "args")).containsEntry("type", "object");
    assertThat(property(actionToolkit, McpActionTools.PREPARE, "args"))
        .containsEntry("type", "object");
    assertThat(CodeArtifactTools.class.getMethods())
        .extracting(Method::getName)
        .contains("attachV2");
  }

  @Test
  void toolkitDispatchesNativeManifestToReserve() {
    CodeArtifacts code = mock(CodeArtifacts.class);
    ManagedSandbox sandbox = mock(ManagedSandbox.class);
    CodeArtifactTools tools =
        new CodeArtifactTools(code, mock(WorkspaceFiles.class), Schedulers.immediate());
    ExecutionLease lease = mock(ExecutionLease.class);
    Toolkit toolkit = tools.attachV2(new Toolkit(), lease, sandbox, () -> true, ignored -> {});
    Map<String, Object> manifest =
        Map.of(
            "title",
            "demo",
            "entrypoint",
            "main.py",
            "runtime",
            "python",
            "files",
            java.util.List.of(
                Map.of("role", "source", "relativePath", "main.py", "workspacePath", "main.py"),
                Map.of(
                    "role",
                    "environment",
                    "relativePath",
                    "requirements.txt",
                    "workspacePath",
                    "requirements.txt")));
    Map<String, Object> input = Map.of("manifest", manifest);
    ToolUseBlock call =
        ToolUseBlock.builder()
            .id("call")
            .name("prepare_code_artifact")
            .input(input)
            .content(com.donts.backend.common.json.JsonUtils.toJson(input))
            .build();
    ToolCallParam param = ToolCallParam.builder().toolUseBlock(call).input(input).build();
    assertThat(property(toolkit, "prepare_code_artifact", "manifest"))
        .containsEntry("type", "object");
    toolkit.callTool(param).block();
    ArgumentCaptor<CodeArtifactManifest> captured =
        ArgumentCaptor.forClass(CodeArtifactManifest.class);
    verify(code).reserve(eq(lease), captured.capture(), eq("call"), eq(0));
    assertThat(captured.getValue().title()).isEqualTo("demo");
    assertThat(captured.getValue().files()).hasSize(2);
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> property(Toolkit toolkit, String name, String field) {
    Map<String, Object> properties =
        (Map<String, Object>)
            toolkit.getToolSchemas().stream()
                .filter(schema -> schema.getName().equals(name))
                .findFirst()
                .orElseThrow()
                .getParameters()
                .get("properties");
    return (Map<String, Object>) properties.get(field);
  }
}
