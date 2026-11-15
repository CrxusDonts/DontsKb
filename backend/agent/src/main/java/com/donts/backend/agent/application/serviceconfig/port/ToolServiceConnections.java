package com.donts.backend.agent.application.serviceconfig.port;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import java.util.Optional;

public interface ToolServiceConnections {
  Optional<ToolServiceConnection> current(String owner, ToolServiceProvider provider);

  Optional<ToolServiceConnection> freeze(String owner, String taskId, ToolServiceProvider provider);

  Optional<ToolServiceConnection> forTask(
      String owner, String taskId, ToolServiceProvider provider);

  ToolServiceConnection pinned(String owner, ToolServiceProvider provider, String version);

  /** 已禁用的连接仍允许清理原实例，但不能创建或执行新请求。 */
  ToolServiceConnection forCleanup(String owner, ToolServiceProvider provider, String version);
}
