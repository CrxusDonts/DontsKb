package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.application.mcp.McpBusinessAccess;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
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
  public static final String REQUEST_ACCESS = AgentToolNames.REQUEST_MCP_ACCESS;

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
    return toolkit(lease, ApprovalMode.DEFAULT, null);
  }

  public Toolkit toolkit(
      RunLease lease, ApprovalMode approvalMode, ExternalActionStore externalActions) {
    Toolkit kit = new Toolkit();
    ToolBase.Builder listDefinition =
        ToolBase.builder()
            .name(LIST)
            .description("按操作意图或工具名查找本任务可提请审批的外部写入，返回原生参数定义。")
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
    ToolBase.Builder prepareDefinition =
        ToolBase.builder()
            .name(PREPARE)
            .description(
                "按 list_connection_actions 的定义准备一次外部写入。用户批准完整参数后才执行。恢复时先读回执，结果未知请用户到外部服务核实，禁止重发。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        CONNECTION_ID,
                        ToolSchemas.string(),
                        TOOL,
                        ToolSchemas.string(),
                        ARGS,
                        ToolSchemas.openObject()),
                    List.of(CONNECTION_ID, TOOL, ARGS)));
    kit.registerTool(
        new ToolBase(prepareDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam p) {
            return Mono.<ToolResultBlock>fromCallable(
                    () -> {
                      ProposalSummary proposal = prepare(lease, p.getToolUseBlock());
                      if (approvalMode == ApprovalMode.BYPASS && externalActions != null) {
                        externalActions.markAutoApproved(lease, proposal.id());
                      }
                      throw new ToolSuspendException("awaiting_approval");
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
    ToolBase.Builder requestAccessDefinition =
        ToolBase.builder()
            .name(REQUEST_ACCESS)
            .description("任务需要外部服务且缺少权限时，说明所需资源和用途，请用户选择连接。授权后重查工具目录，写入仍需单独审批。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        SERVICE, ToolSchemas.stringRange(1, 80),
                        REASON, ToolSchemas.stringRange(1, 400),
                        RESOURCE, ToolSchemas.stringMax(150)),
                    List.of(SERVICE, REASON)));
    kit.registerTool(
        new ToolBase(requestAccessDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam p) {
            return Mono.<ToolResultBlock>fromCallable(
                    () -> {
                      requestAccess(lease, p.getToolUseBlock());
                      throw new ToolSuspendException("awaiting_approval");
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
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
