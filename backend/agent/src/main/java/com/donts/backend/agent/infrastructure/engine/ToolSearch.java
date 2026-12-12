package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.embedding.port.ToolSemanticSearch;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.mcp.McpToolDirectory;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 统一发现入口。只展开已准入的定义，不转发操作、不改权限或注册表。 */
@Component
@RequiredArgsConstructor
public class ToolSearch {
  /** 只从本工具的成功回执重建本任务已加载工具。 */
  static final String LOADED = "dontskb.loadedTools";

  /** 发现请求必填字段。 */
  private static final String QUERY = "query";

  /** 仅外部工具支持的连接过滤条件。 */
  private static final String CONNECTION = "connectionId";

  /** 仅外部工具支持的动作分类。 */
  private static final String KIND = "kind";

  /** 经授权的外部工具目录。 */
  private final McpToolDirectory remote;

  /** 只对内置能力摘要做语义召回。 */
  private final ToolSemanticSearch semantic;

  /** 隔离数据库和向量服务的阻塞调用。 */
  private final Scheduler agentBlockingScheduler;

  /** 根据本轮工具快照生成发现入口。只读任务不会暴露 MCP 选项。 */
  public Toolkit toolkit(RunLease lease, Set<String> admitted, boolean readOnly) {
    List<AgentTool> local =
        Arrays.stream(AgentTool.values())
            .filter(tool -> admitted.contains(tool.getCode()) && tool.getExposure().deferred())
            .toList();
    boolean mcp = !readOnly && admitted.contains(AgentToolNames.MCP_CALL);
    String choices =
        local.stream()
            .map(tool -> tool.getCode() + "（" + tool.getExposure().summary() + "）")
            .collect(Collectors.joining("、"));
    String description =
        (readOnly ? "仅查询。" : "")
            + "按名称或用途加载下列管理工具，下一轮再调用。"
            + choices
            + (mcp ? "。可查外部 MCP 连接和已授权工具，匹配后用 mcp_call 调用。" : "");
    ToolInputSchema<Request> input = schema(mcp);
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.TOOL_SEARCH)
            .description(description)
            .inputSchema(input.jsonSchema())
            .readOnly(true)
            .concurrencySafe(true);
    Toolkit toolkit = new Toolkit();
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            String id = param.getToolUseBlock().getId();
            Request request;
            try {
              request = input.decode(param.getInput());
            } catch (IllegalArgumentException invalid) {
              return Mono.just(
                  NativeToolFailure.NEEDS_CORRECTION.result(
                      id, AgentToolNames.TOOL_SEARCH, "invalid_argument", invalid.getMessage()));
            }
            return Mono.fromCallable(() -> discover(lease, id, request, local, mcp))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private ToolResultBlock discover(
      RunLease lease, String id, Request request, List<AgentTool> local, boolean mcp) {
    boolean remoteOnly = request.connectionId() != null || request.kind() != null;
    ToolRanking ranking = new ToolRanking(request.query());
    List<String> loaded =
        remoteOnly
            ? List.of()
            : ranking.select(
                local,
                () ->
                    semantic.similarities(
                        lease.ownerId(),
                        request.query(),
                        local.stream()
                            .collect(
                                Collectors.toMap(AgentTool::getCode, ToolRanking::description))));
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("loaded", loaded);
    if (mcp && (remoteOnly || !ranking.exactNames())) {
      result.putAll(
          remote.find(
              lease,
              request.query(),
              request.connectionId(),
              request.kind() == null ? "all" : request.kind()));
      if (!loaded.isEmpty()) {
        result.remove("hint");
      }
    } else if (loaded.isEmpty()) {
      result.put("hint", "未匹配当前目录。可加载的内置工具已全部列在说明中。");
    }
    TextBlock receipt = TextBlock.builder().text(JsonUtils.toJson(result)).build();
    return ToolResultBlock.of(receipt, Map.of(LOADED, loaded))
        .withIdAndName(id, AgentToolNames.TOOL_SEARCH)
        .withState(ToolResultState.SUCCESS);
  }

  private static ToolInputSchema<Request> schema(boolean mcp) {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(QUERY, ToolSchemas.stringRange(1, 200));
    List<String> kinds = List.of("all", "read", "action");
    if (mcp) {
      fields.put(CONNECTION, ToolSchemas.described(ToolSchemas.stringRange(1, 80), "仅查该 MCP 连接"));
      fields.put(KIND, ToolSchemas.described(ToolSchemas.stringEnum(kinds), "仅查 MCP，可筛选读或写"));
    }
    return ToolInputSchema.object(
        fields,
        List.of(QUERY),
        args -> {
          String query = ToolInputSchema.text(args, QUERY);
          String connection = ToolInputSchema.text(args, CONNECTION);
          String kind = ToolInputSchema.text(args, KIND);
          if (query.length() > 200
              || (connection != null && connection.length() > 80)
              || (kind != null && !kinds.contains(kind))) {
            throw new IllegalArgumentException("工具检索参数超出范围");
          }
          return new Request(query, connection, kind);
        });
  }

  /** 按用途或名称查找，连接和分类仅适用于外部工具。
   *
   * @param query 名称或意图
   * @param connectionId 可选的外部连接
   * @param kind 可选的外部操作类型
   */
  private record Request(String query, String connectionId, String kind) {}
}
