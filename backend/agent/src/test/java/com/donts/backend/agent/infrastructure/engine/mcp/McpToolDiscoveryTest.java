package com.donts.backend.agent.infrastructure.engine.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnectionStore;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class McpToolDiscoveryTest {
  @Test
  void intentReturnsAtMostFiveAuthorizedNativeDefinitionsWithoutDuplicates() {
    var tools =
        IntStream.range(0, 100)
            .mapToObj(
                i ->
                    new McpToolView(
                        "issue_" + i,
                        "Issue description 查询工单",
                        "read",
                        true,
                        Map.of(
                            "type",
                            "object",
                            "properties",
                            Map.of("query", Map.of("type", "string")))))
            .toList();
    var mapper = mock(McpMapper.class);
    var identity = mock(ExecutionIdentity.class);
    var store = new MybatisMcpConnectionStore(mapper, null, null, identity, null, null, null);
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .sessionDigest("session")
            .taskId("task")
            .goalRevision(1L)
            .build();
    var connection =
        McpConnectionData.builder()
            .id("a")
            .name("fixture")
            .testedAt(java.time.Instant.EPOCH)
            .catalog(JsonUtils.toJson(tools))
            .build();
    String hash = MybatisMcpConnectionStore.hash(connection.catalog());
    var scopes =
        new java.util.ArrayList<>(
            tools.stream()
                .map(
                    tool ->
                        new McpScope(
                            "a",
                            "fixture",
                            tool.name(),
                            tool.name().equals("issue_1") ? "old" : hash,
                            "grant"))
                .toList());
    scopes.addFirst(scopes.getFirst());
    when(identity.isActive(any())).thenReturn(true);
    when(mapper.scopes("owner", "task", "session")).thenReturn(scopes);
    when(mapper.list("owner")).thenReturn(List.of(connection));
    var catalogs = store.discover(lease, null);
    verify(mapper).scopes("owner", "task", "session");
    verify(mapper).list("owner");
    verifyNoMoreInteractions(mapper);
    assertThat(catalogs.getFirst().tools()).hasSize(99);
    var selected = McpToolDiscovery.find("issue", "read", catalogs);
    String output = JsonUtils.toJson(selected);
    assertThat(selected).hasSize(5);
    assertThat(McpToolDiscovery.find("issue_7", "read", catalogs))
        .singleElement()
        .satisfies(row -> assertThat(row).containsEntry("toolName", "issue_7"));
    assertThat(McpToolDiscovery.find("查一下工单", "read", catalogs)).hasSize(5);
    assertThat(catalogs.getFirst().tools()).extracting(McpToolView::name).doesNotContain("issue_1");
    assertThat(McpToolDiscovery.find("盘点工作区的文章目录和收集箱统计", "all", catalogs)).isEmpty();
    assertThat(McpToolDiscovery.find("issue", "action", catalogs)).isEmpty();
    assertThat(output).contains("\"inputSchema\"", "\"query\":{\"type\":\"string\"}");
  }
}
