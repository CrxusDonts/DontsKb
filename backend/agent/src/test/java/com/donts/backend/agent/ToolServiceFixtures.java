package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.Optional;

/** 显式测试连接；应用部署配置不提供供应商凭据。 */
public final class ToolServiceFixtures {
  private ToolServiceFixtures() {}

  public static ToolServiceConnections connections() {
    return connections("test-only", "fixed");
  }

  public static ToolServiceConnections connections(String key, String template) {
    ToolServiceConnections connections = mock(ToolServiceConnections.class);
    when(connections.current(anyString(), any()))
        .thenAnswer(
            i ->
                Optional.of(
                    connection(i.getArgument(0), i.getArgument(1), "version", key, template)));
    when(connections.freeze(anyString(), anyString(), any()))
        .thenAnswer(
            i ->
                Optional.of(
                    connection(i.getArgument(0), i.getArgument(2), "version", key, template)));
    when(connections.forTask(anyString(), anyString(), any()))
        .thenAnswer(
            i ->
                Optional.of(
                    connection(i.getArgument(0), i.getArgument(2), "version", key, template)));
    when(connections.pinned(anyString(), any(), anyString()))
        .thenAnswer(
            i -> connection(i.getArgument(0), i.getArgument(1), i.getArgument(2), key, template));
    when(connections.forCleanup(anyString(), any(), anyString()))
        .thenAnswer(
            i -> connection(i.getArgument(0), i.getArgument(1), i.getArgument(2), key, template));
    return connections;
  }

  private static ToolServiceConnection connection(
      String owner, ToolServiceProvider provider, String version, String key, String template) {
    return new ToolServiceConnection(owner, provider, version, key, template);
  }

  public static ExecutionLease lease() {
    return ExecutionLease.builder().ownerId("owner").taskId("task").build();
  }
}
