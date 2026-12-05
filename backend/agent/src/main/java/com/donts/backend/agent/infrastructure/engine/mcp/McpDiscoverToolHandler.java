package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 统一 MCP 服务与工具发现工具（{@code mcp_discover}）：合并只读与写入工具发现，
 * 同时列举当前账号可用连接概览，无授权匹配时明确提示调用 {@code mcp_call(mode="request_access")}。
 */
@Component
@RequiredArgsConstructor
public class McpDiscoverToolHandler {
  /** 参数名：意图关键词或远端工具名。 */
  private static final String FIELD_QUERY = "query";

  /** 参数名：可选连接 ID 过滤。 */
  private static final String FIELD_CONNECTION_ID = "connectionId";

  /** 参数名：工具风险类别过滤。 */
  private static final String FIELD_KIND = "kind";

  /** 类别：全部工具。 */
  private static final String KIND_ALL = "all";

  /** 类别：仅只读查询工具。 */
  private static final String KIND_READ = "read";

  /** 类别：仅外部写入操作工具。 */
  private static final String KIND_ACTION = "action";

  /** MCP 连接与授权范围查询端口。 */
  private final McpConnectionStore connections;

  /** 运行租约围栏端口。 */
  private final TaskFence fence;

  /** 隔离阻塞 I/O 的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /**
   * 构造只含 {@code mcp_discover} 的工具箱。
   *
   * @param lease 当前运行可信租约
   * @return 装配好的 Toolkit
   */
  public Toolkit toolkit(RunLease lease) {
    Toolkit toolkit = new Toolkit();
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(
        FIELD_QUERY,
        ToolSchemas.described(ToolSchemas.stringRange(1, 200), "可选查询意图或远端工具名；省略时列举当前任务已授权工具"));
    properties.put(
        FIELD_CONNECTION_ID, ToolSchemas.described(ToolSchemas.stringMax(80), "可选连接 ID 过滤"));
    properties.put(
        FIELD_KIND,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of(KIND_ALL, KIND_READ, KIND_ACTION)),
            "筛选工具类别：all（默认）、read（只读查询）或 action（写入操作）"));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.MCP_DISCOVER)
            .description("查看当前账号配置的外部 MCP 连接，并按意图检索本任务已授权的只读/写入工具原生参数 Schema。")
            .readOnly(true)
            .concurrencySafe(true)
            .inputSchema(ToolSchemas.object(properties, List.of()));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(() -> discover(lease, param))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private ToolResultBlock discover(RunLease lease, ToolCallParam param) {
    Map<String, Object> input = param.getInput() == null ? Map.of() : param.getInput();
    String query = optionalString(input, FIELD_QUERY, 200);
    String connectionId = optionalString(input, FIELD_CONNECTION_ID, 80);
    String kind = StringUtils.defaultIfBlank(optionalString(input, FIELD_KIND, 20), KIND_ALL);
    if (!List.of(KIND_ALL, KIND_READ, KIND_ACTION).contains(kind)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    String resultJson =
        fence.fenced(
            lease,
            () -> {
              List<McpScope> scopes = connections.scopes(lease);
              List<Map<String, Object>> tools =
                  McpToolDiscovery.find(
                      query,
                      connectionId,
                      kind,
                      scopes,
                      (conn, tool) -> connections.resolve(lease, conn, tool),
                      (conn, tool) -> connections.resolveAction(lease, conn, tool));
              List<Map<String, Object>> activeConnections =
                  connections.list(lease.ownerId()).stream()
                      .filter(conn -> conn.revokedAt() == null)
                      .map(McpDiscoverToolHandler::summarizeConnection)
                      .toList();
              Map<String, Object> payload = new LinkedHashMap<>();
              payload.put("connections", activeConnections);
              payload.put("tools", tools);
              if (tools.isEmpty()) {
                payload.put(
                    "hint",
                    "当前任务尚未匹配到已授权工具。如需访问外部服务，请调用 mcp_call(mode=\"request_access\", service=..., reason=...) 申请用户授权。");
              }
              return JsonUtils.toJson(payload);
            });
    return ToolResultBlock.text(resultJson)
        .withIdAndName(param.getToolUseBlock().getId(), AgentToolNames.MCP_DISCOVER);
  }

  private static Map<String, Object> summarizeConnection(McpConnectionView view) {
    Map<String, Object> item = new LinkedHashMap<>();
    item.put("connectionId", view.id());
    item.put("name", view.name());
    item.put("profile", view.profile());
    item.put("ready", view.testedAt() != null && view.errorCode() == null);
    return item;
  }

  private static String optionalString(Map<String, Object> input, String key, int maxLen) {
    Object raw = input.get(key);
    if (raw == null) {
      return null;
    }
    if (!(raw instanceof String text) || text.length() > maxLen) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return StringUtils.stripToNull(text);
  }
}
