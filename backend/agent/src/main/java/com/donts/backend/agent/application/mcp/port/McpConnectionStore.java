package com.donts.backend.agent.application.mcp.port;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpConnectionOptions;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolCatalog;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;

/**
 * MCP 连接配置、设备授权与任务调用审计的持久化端口。
 */
public interface McpConnectionStore {
  List<McpConnectionView> list(String owner);

  McpConnectionView create(
      SessionReference session,
      String operation,
      String name,
      String profile,
      String endpoint,
      String authMode,
      String credential);

  List<McpConnectionOptions> options();

  McpConnectionData businessConnection(String owner, String id);

  McpToolView catalogTool(String owner, String connectionId, String tool);

  McpConnectionView probe(SessionReference session, String id);

  void revoke(SessionReference session, String id);

  void freeze(String owner, String task, String session);

  List<McpScope> scopes(RunLease lease);

  /** 在租约内批量读取发现目录，调用时仍按单项实时复核。 */
  List<McpToolCatalog> discover(RunLease lease, String connectionId);

  McpConnectionData resolve(RunLease lease, String connection, String tool);

  McpConnectionData resolveAction(RunLease lease, String connection, String tool);

  void begin(RunLease lease, String call, String connection, String tool, String inputHash);

  void audit(
      RunLease lease, String call, String connection, String tool, String status, String digest);
}
