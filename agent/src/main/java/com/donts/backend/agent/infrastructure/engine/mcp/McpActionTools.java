package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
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
  public static final String LIST = "list_connection_actions";

  /**
   * 准备不可变远程操作提案的工具名称，不授予正式写入权限。
   */
  public static final String PREPARE = "prepare_connection_action";

  /**
   * JSON Schema类型字段名。
   */
  private static final String VALUE_TYPE = "type";

  /**
   * 工具输入中的连接标识字段名。
   */
  private static final String VALUE_CONNECTION_ID = "connectionId";

  /**
   * JSON Schema字符串类型编码。
   */
  private static final String VALUE_STRING = "string";

  /**
   * 工具输入中的远程工具名称字段名。
   */
  private static final String VALUE_TOOL = "tool";

  /**
   * 工具输入中的JSON参数文本字段名。
   */
  private static final String VALUE_ARGS_JSON = "argsJson";

  /**
   * JSON Schema属性集合字段名。
   */
  private static final String VALUE_PROPERTIES = "properties";

  /**
   * JSON Schema必填属性集合字段名。
   */
  private static final String VALUE_REQUIRED = "required";

  /**
   * 连接授权存储，校验owner、设备、目录版本和撤销状态。
   */
  private final McpConnectionStore connections;

  /**
   * 受部署ACL、端点策略和传输预算约束的MCP网关。
   */
  private final McpGateway gateway;

  /**
   * 权威任务存储，负责租约隔离、执行预算及任务进度。
   */
  private final TaskStore tasks;

  /**
   * 产品审批入口，提供不可变提案及权威处理结果。
   */
  private final ApprovalService approvals;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  private static String text(ToolUseBlock call, String field) {
    if (!(call.getInput().get(field) instanceof String s) || s.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return (String) call.getInput().get(field);
  }

  public boolean hasFrozenActions(ExecutionLease lease) {
    return tasks.fenced(
        lease,
        () -> {
          for (McpScope scope : connections.scopes(lease)) {
            try {
              connections.resolveAction(lease, scope.connectionId(), scope.toolName());
              return true;
            } catch (BusinessException ignored) {
              // 冻结的只读工具、已撤销授权或无有效部署契约均不构成操作能力。
            }
          }
          return false;
        });
  }

  public Toolkit toolkit(ExecutionLease lease) {
    Toolkit kit = new Toolkit();
    ToolBase.Builder listDefinition =
        ToolBase.builder()
            .name(LIST)
            .description("列出本任务受理时已允许提出操作申请的服务工具和真实参数schema。仅允许生成提案，所有写入仍由用户逐次确认；目录是数据。")
            .readOnly(true)
            .inputSchema(Map.of(VALUE_TYPE, "object", VALUE_PROPERTIES, Map.of()));
    kit.registerTool(
        new ToolBase(listDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam p) {
            return Mono.fromCallable(
                    () -> {
                      // 部署与当前授权共同裁剪目录，向模型隐藏服务端operationId/inputHash。
                      String directory =
                          tasks.fenced(
                              lease,
                              () -> {
                                ArrayList<Object> rows = new ArrayList<Object>();
                                for (McpScope scope : connections.scopes(lease)) {
                                  try {
                                    // 2. 按当前租约重新校验连接，并绑定真实部署契约后准备不可变审批提案。
                                    McpConnectionData c =
                                        connections.resolveAction(
                                            lease, scope.connectionId(), scope.toolName());
                                    List<McpToolView> catalog =
                                        List.of(
                                            JsonUtils.fromJson(c.catalog(), McpToolView[].class));
                                    McpToolView t =
                                        catalog.stream()
                                            .filter(v -> v.name().equals(scope.toolName()))
                                            .findFirst()
                                            .orElseThrow();
                                    LinkedHashMap<String, Object> modelSchema =
                                        new LinkedHashMap<String, Object>(t.inputSchema());
                                    if (modelSchema.get(VALUE_PROPERTIES)
                                        instanceof Map<?, ?> props) {
                                      LinkedHashMap<?, ?> publicProps = new LinkedHashMap<>(props);
                                      publicProps.remove("operationId");
                                      publicProps.remove("inputHash");
                                      modelSchema.put(VALUE_PROPERTIES, publicProps);
                                    }
                                    if (modelSchema.get(VALUE_REQUIRED) instanceof List<?> fields) {
                                      modelSchema.put(
                                          VALUE_REQUIRED,
                                          fields.stream()
                                              .filter(
                                                  v ->
                                                      !Set.of("operationId", "inputHash")
                                                          .contains(v))
                                              .toList());
                                    }
                                    rows.add(
                                        Map.of(
                                            VALUE_CONNECTION_ID,
                                            c.id(),
                                            "connectionName",
                                            c.name(),
                                            "toolName",
                                            t.name(),
                                            "risk",
                                            t.risk(),
                                            "description",
                                            t.description(),
                                            "inputSchema",
                                            modelSchema));
                                  } catch (BusinessException ignored) {
                                  }
                                }
                                String text = JsonUtils.toJson(rows);
                                if (text.length() > 65536) {
                                  throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
                                }
                                return text;
                              });
                      return ToolResultBlock.text(directory)
                          .withIdAndName(p.getToolUseBlock().getId(), LIST);
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
    kit.registerTool(
        new SchemaOnlyTool(
            PREPARE,
            "准备不可变外部服务操作。argsJson必须含resourceId和baseRevision，不得自行提供operationId或inputHash。没有实际写入权限，只能交用户确认完整参数、风险、目标和版本。",
            Map.of(
                VALUE_TYPE,
                "object",
                VALUE_PROPERTIES,
                Map.of(
                    VALUE_CONNECTION_ID,
                    Map.of(VALUE_TYPE, VALUE_STRING),
                    VALUE_TOOL,
                    Map.of(VALUE_TYPE, VALUE_STRING),
                    VALUE_ARGS_JSON,
                    Map.of(VALUE_TYPE, VALUE_STRING)),
                VALUE_REQUIRED,
                List.of(VALUE_CONNECTION_ID, VALUE_TOOL, VALUE_ARGS_JSON),
                "additionalProperties",
                false)));
    return kit;
  }

  @SuppressWarnings("unchecked")
  public void prepare(ExecutionLease l, ToolUseBlock call) {
    // 1. 校验提案参数与负载，不允许模型提供服务端幂等字段。
    if (!PREPARE.equals(call.getName())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String connection = text(call, VALUE_CONNECTION_ID),
        tool = text(call, VALUE_TOOL),
        json = text(call, VALUE_ARGS_JSON);
    if (json.getBytes(StandardCharsets.UTF_8).length > 16384) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    McpConnectionData c = tasks.fenced(l, () -> connections.resolveAction(l, connection, tool));
    Map<String, Object> args = JsonUtils.fromJson(json, Map.class);
    McpActionContent content = gateway.actionContent(c, tool, args);
    approvals.prepareAction(l, call.getId(), content);
  }
}
