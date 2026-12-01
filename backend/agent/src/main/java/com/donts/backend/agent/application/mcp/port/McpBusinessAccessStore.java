package com.donts.backend.agent.application.mcp.port;

import com.donts.backend.agent.application.mcp.dto.McpBusinessGrantView;
import java.util.List;

/** 账号业务授权及任务冻结范围的持久化契约。 */
public interface McpBusinessAccessStore {
  void freeze(String owner, String task);

  boolean sameFence(String owner, String proposal);

  McpBusinessGrantView grant(
      String owner, String connection, String resource, String catalogHash, List<String> tools);

  void attach(String owner, String task, String grant);

  List<McpBusinessGrantView> grants(String owner, String connection);

  boolean revoke(String owner, String grant);

  String connectionProfile(String owner, String connection);

  boolean allowed(String owner, String task, String connection, String tool, String resource);
}
