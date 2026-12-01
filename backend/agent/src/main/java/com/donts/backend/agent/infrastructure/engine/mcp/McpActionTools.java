package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.application.mcp.McpBusinessAccess;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@Component
@RequiredArgsConstructor
public class McpActionTools {
  /**
   * 列出可申请审批的远程操作工具的稳定名称。
   */
  public static final String LIST = AgentToolNames.LIST_CONNECTION_ACTIONS;

  /**
   * 准备不可变远程操作提案的工具名称，不授予正式写入权限。
   */
  public static final String PREPARE = AgentToolNames.PREPARE_CONNECTION_ACTION;

  /** 请求用户选择连接并授予本任务业务范围。 */
  public static final String REQUEST_ACCESS =
      com.donts.backend.agent.domain.task.model.AgentToolNames.REQUEST_MCP_ACCESS;

  /**
   * 工具输入中的连接标识字段名。
   */
  private static final String CONNECTION_ID = "connectionId";

  /**
   * 工具输入中的远程工具名称字段名。
   */
  private static final String TOOL = "tool";

  /** 原生对象参数字段名。 */
  private static final String ARGS = "args";

  /** 访问请求的 service 参数。 */
  private static final String SERVICE = "service";

  /** 访问请求的 reason 参数。 */
  private static final String REASON = "reason";

  /** 访问请求的 resource 参数。 */
  private static final String RESOURCE = "resource";

  /**
   * 连接授权存储，校验owner、设备、目录版本和撤销状态。
   */
  private final McpConnectionStore connections;

  /**
   * 受部署ACL、端点策略和传输预算约束的MCP网关。
   */
  private final McpGateway gateway;

  /**
   * 保存任务进度，并管理执行租约和预算。
   */
  private final TaskFence tasks;

  /**
   * 创建不可变提案并读取审批结果。
   */
  private final ApprovalService approvals;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  /** 任务已授权业务范围的参数级核对。 */
  private final McpBusinessAccess businessAccess;

  /** 处理无覆盖范围时的显式访问申请。 */
  private final McpAccessRequests accessRequests;

  private static String text(ToolUseBlock call, String field) {
    if (!(call.getInput().get(field) instanceof String s) || s.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return (String) call.getInput().get(field);
  }

  public Toolkit toolkit(RunLease lease) {
    Toolkit kit = new Toolkit();
    ToolBase.Builder listDefinition =
        ToolBase.builder()
            .name(LIST)
            .description("按写入意图或确切工具名查找可提请批准的 MCP 工具，返回最多五个原始 schema。")
            .readOnly(true)
            .inputSchema(McpToolDiscovery.schema());
    kit.registerTool(
        new ToolBase(listDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam p) {
            return Mono.fromCallable(
                    () -> {
                      String directory =
                          tasks.fenced(
                              lease,
                              () ->
                                  McpToolDiscovery.find(
                                      p,
                                      connections.scopes(lease),
                                      (connection, tool) ->
                                          connections.resolveAction(lease, connection, tool),
                                      true));
                      return ToolResultBlock.text(directory)
                          .withIdAndName(p.getToolUseBlock().getId(), LIST);
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
    kit.registerTool(
        new SchemaOnlyTool(
            PREPARE,
            "按原始工具 schema 准备一步不可变外部操作。args 为完整原生参数，交用户确认后才会提交。",
            ToolSchemas.object(
                Map.of(
                    CONNECTION_ID,
                    ToolSchemas.string(),
                    TOOL,
                    ToolSchemas.string(),
                    ARGS,
                    ToolSchemas.openObject()),
                List.of(CONNECTION_ID, TOOL, ARGS))));
    kit.registerTool(
        new SchemaOnlyTool(
            REQUEST_ACCESS,
            "请求用户选择一个服务连接并授权当前任务业务范围。说明服务用途和所需资源，发出申请后等待用户。",
            ToolSchemas.object(
                Map.of(
                    SERVICE, ToolSchemas.stringRange(1, 80),
                    REASON, ToolSchemas.stringRange(1, 400),
                    RESOURCE, ToolSchemas.stringMax(150)),
                List.of(SERVICE, REASON))));
    return kit;
  }

  public ProposalSummary requestAccess(RunLease lease, ToolUseBlock call) {
    if (!REQUEST_ACCESS.equals(call.getName())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object resource = call.getInput().get(RESOURCE);
    if (resource != null && !(resource instanceof String)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return accessRequests.prepare(
        lease, call.getId(), text(call, SERVICE), text(call, REASON), (String) resource);
  }

  @SuppressWarnings("unchecked")
  public ProposalSummary prepare(RunLease l, ToolUseBlock call) {
    // 1. 校验原生提案参数及负载上限。
    if (!PREPARE.equals(call.getName())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String connection = text(call, CONNECTION_ID);
    String tool = text(call, TOOL);
    Object raw = call.getInput().get(ARGS);
    if (!call.getInput().keySet().equals(Set.of(CONNECTION_ID, TOOL, ARGS))
        || !(raw instanceof Map<?, ?>)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String json = JsonUtils.toJson(raw);
    if (json.getBytes(StandardCharsets.UTF_8).length > 16384) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    Map<String, Object> args = JsonUtils.fromJson(json, Map.class);
    McpConnectionData c =
        tasks.fenced(
            l,
            () -> {
              McpConnectionData authorized = connections.resolveAction(l, connection, tool);
              businessAccess.requireAllowed(l.ownerId(), l.taskId(), connection, tool, args);
              return authorized;
            });
    McpActionContent content = gateway.actionContent(c, tool, args);
    return approvals.prepareAction(l, call.getId(), content);
  }
}
