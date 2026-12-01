package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import io.agentscope.core.tool.Toolkit;
import java.lang.reflect.Method;
import java.util.Map;
import org.junit.jupiter.api.Test;

class StructuredToolInputTest {
  @Test
  void schemasExposeCurrentObjects() throws Exception {
    McpTools reads =
        new McpTools(
            null,
            null,
            null,
            null,
            null,
            null,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class));
    McpActionTools actions =
        new McpActionTools(
            null,
            null,
            null,
            null,
            null,
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpBusinessAccess.class),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.McpAccessRequests.class));
    RunLease lease = mock(RunLease.class);
    Method read = McpTools.class.getMethod("toolkit", RunLease.class);
    Method action = McpActionTools.class.getMethod("toolkit", RunLease.class);
    Toolkit readToolkit = (Toolkit) read.invoke(reads, lease);
    Toolkit actionToolkit = (Toolkit) action.invoke(actions, lease);
    assertThat(property(readToolkit, McpTools.QUERY, "args")).containsEntry("type", "object");
    assertThat(property(actionToolkit, McpActionTools.PREPARE, "args"))
        .containsEntry("type", "object");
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
