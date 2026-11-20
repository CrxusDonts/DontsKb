package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class OwnerSandboxAvailability implements SandboxAvailability {
  /** 可信账号的当前和任务冻结连接。 */
  private final ToolServiceConnections connections;

  /** 连接状态加密的部署前提。 */
  private final SandboxProperties properties;

  @Override
  public boolean available(String owner) {
    return missing(owner).isEmpty();
  }

  @Override
  public String templateId(String owner) {
    return connections
        .current(owner, ToolServiceProvider.E2B)
        .map(ToolServiceConnection::templateId)
        .orElse(null);
  }

  @Override
  public List<String> missing(String owner) {
    List<String> missing = new ArrayList<>();
    if (connections.current(owner, ToolServiceProvider.E2B).isEmpty()) {
      missing.add("e2bService");
    }
    if (!properties.stateReady()) {
      missing.add("stateMasterKey");
    }
    return List.copyOf(missing);
  }

  @Override
  public String credentialVersion(String owner, String taskId) {
    return task(owner, taskId).version();
  }

  @Override
  public String taskTemplate(String owner, String taskId) {
    return connections
        .forTask(owner, taskId, ToolServiceProvider.E2B)
        .map(ToolServiceConnection::templateId)
        .orElse(null);
  }

  @Override
  public boolean internetEnabled(String owner) {
    return connections
        .current(owner, ToolServiceProvider.E2B)
        .map(ToolServiceConnection::allowInternet)
        .orElse(false);
  }

  @Override
  public boolean taskAllowInternet(String owner, String taskId) {
    return connections
        .forTask(owner, taskId, ToolServiceProvider.E2B)
        .map(ToolServiceConnection::allowInternet)
        .orElse(false);
  }

  private ToolServiceConnection task(String owner, String taskId) {
    return connections
        .forTask(owner, taskId, ToolServiceProvider.E2B)
        .orElseThrow(() -> new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
  }
}
