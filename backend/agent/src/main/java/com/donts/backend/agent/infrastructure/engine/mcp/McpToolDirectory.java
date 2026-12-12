package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.mcp.dto.McpToolCatalog;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 只从当前租约内实时核验的授权范围选出原生 MCP 定义。 */
@Component
@RequiredArgsConstructor
public class McpToolDirectory {
  /** 已连接服务与工具授权。 */
  private final McpConnectionStore connections;

  /** 本次任务租约。 */
  private final TaskFence fence;

  /** 返回连接概览和已授权工具。服务端目录与工具参数均不送入外部向量服务。 */
  public Map<String, Object> find(RunLease lease, String query, String connectionId, String kind) {
    return fence.fenced(
        lease,
        () -> {
          List<McpToolCatalog> catalogs = connections.discover(lease, connectionId);
          List<Map<String, Object>> tools = McpToolDiscovery.find(query, kind, catalogs);
          List<Map<String, Object>> active =
              catalogs.stream().map(McpToolDirectory::summarizeConnection).limit(20).toList();
          Map<String, Object> payload = new LinkedHashMap<>();
          payload.put("connections", active);
          payload.put("tools", tools);
          if (tools.isEmpty()) {
            payload.put(
                "hint",
                "未匹配到已授权的外部工具。确需访问外部服务时，用 mcp_call(mode=\"request_access\", service=..., reason=...) 申请授权。");
          }
          return payload;
        });
  }

  private static Map<String, Object> summarizeConnection(McpToolCatalog view) {
    Map<String, Object> item = new LinkedHashMap<>();
    item.put("connectionId", view.id());
    item.put("name", view.name());
    item.put("profile", view.profile());
    item.put("ready", view.ready());
    return item;
  }
}
