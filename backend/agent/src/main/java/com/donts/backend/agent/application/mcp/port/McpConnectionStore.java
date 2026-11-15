package com.donts.backend.agent.application.mcp.port;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpGrantView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;

public interface McpConnectionStore {
  List<McpConnectionView> list(String owner);

  List<String> profiles();

  McpConnectionView create(
      SessionReference session, String operation, String name, String profile, String credential);

  McpConnectionView probe(SessionReference session, String id);

  void revoke(SessionReference session, String id);

  List<McpGrantView> grants(SessionReference session, String id);

  McpGrantView grant(
      SessionReference session, String id, String operation, String tool, int seconds);

  void revokeGrant(SessionReference session, String id);

  void freeze(String owner, String task, String session);

  List<McpScope> scopes(ExecutionLease lease);

  McpConnectionData resolve(ExecutionLease lease, String connection, String tool);

  McpConnectionData resolveAction(ExecutionLease lease, String connection, String tool);

  void begin(ExecutionLease lease, String call, String connection, String tool, String inputHash);

  void audit(
      ExecutionLease lease,
      String call,
      String connection,
      String tool,
      String status,
      String digest);
}
