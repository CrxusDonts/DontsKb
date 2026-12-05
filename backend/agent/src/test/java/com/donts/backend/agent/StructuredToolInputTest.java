package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.application.mcp.McpBusinessAccess;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.engine.mcp.McpDiscoverToolHandler;
import io.agentscope.core.tool.Toolkit;
import java.util.Map;
import org.junit.jupiter.api.Test;

class StructuredToolInputTest {
  @Test
  void schemasExposeCurrentObjects() {
    McpDiscoverToolHandler discover = new McpDiscoverToolHandler(null, null, null);
    McpCallToolHandler call =
        new McpCallToolHandler(
            null,
            null,
            null,
            null,
            null,
            null,
            mock(McpBusinessAccess.class),
            mock(McpAccessRequests.class),
            null);
    RunLease lease = mock(RunLease.class);
    Toolkit discoverToolkit = discover.toolkit(lease);
    Toolkit callToolkit = call.toolkit(lease, ApprovalMode.DEFAULT, null);
    assertThat(property(discoverToolkit, AgentToolNames.MCP_DISCOVER, "query"))
        .containsEntry("type", "string");
    assertThat(property(callToolkit, AgentToolNames.MCP_CALL, "arguments"))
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
