package com.donts.backend.agent.infrastructure.engine.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.tool.ToolCallParam;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class McpToolDiscoveryTest {
  @Test
  void intentReturnsAtMostFiveAuthorizedNativeDefinitionsWithoutDuplicates() {
    var tools =
        IntStream.range(0, 10)
            .mapToObj(
                i ->
                    new McpToolView(
                        "issue_" + i,
                        "Issue description",
                        "read",
                        true,
                        Map.of(
                            "type",
                            "object",
                            "properties",
                            Map.of("query", Map.of("type", "string")))))
            .toList();
    var connection =
        McpConnectionData.builder()
            .id("a")
            .name("fixture")
            .catalog(JsonUtils.toJson(tools))
            .build();
    var scopes =
        new java.util.ArrayList<>(
            tools.stream()
                .map(tool -> new McpScope("a", "fixture", tool.name(), "hash", "grant"))
                .toList());
    scopes.addFirst(scopes.getFirst());
    var request = ToolCallParam.builder().input(Map.of("query", "issue")).build();
    var output =
        McpToolDiscovery.find(
            request,
            scopes,
            (id, tool) -> {
              if ("issue_1".equals(tool)) {
                throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
              }
              return connection;
            },
            false);
    List<?> selected = JsonUtils.fromJson(output, List.class);
    assertThat(selected).hasSize(5);
    assertThat(output)
        .contains("issue_0", "issue_2", "issue_5")
        .doesNotContain("issue_1", "issue_6");
    assertThat(output).contains("\"inputSchema\"", "\"query\":{\"type\":\"string\"}");
  }
}
