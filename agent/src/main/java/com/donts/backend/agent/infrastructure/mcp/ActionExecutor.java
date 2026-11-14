package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.WriteTool;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnectionStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.agentscope.core.tool.mcp.McpTool;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import lombok.RequiredArgsConstructor;

/**
 * 执行受控写入、回执核实和只读查询。
 */
@RequiredArgsConstructor
final class ActionExecutor {
  /**
   * 外部写入动作代理工具名称。
   */
  private static final String ACTION_TOOL_NAME = "connection_action";

  /**
   * 保留公开门面的端点选择、授权回调与动态调用顺序。
   */
  private final McpGateway gateway;

  public McpActionContent actionContent(
      McpConnectionData c, String tool, Map<String, Object> args) {
    // 校验业务参数后绑定目录、部署契约与规范化输入指纹，供审批后逐项复核。
    McpActionPolicy.arguments(args);
    if (JsonUtils.toJson(args).getBytes(StandardCharsets.UTF_8).length > 12288) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    WriteTool d = gateway.writeDefinition(c, tool);
    Profile p = gateway.profile(c.profile());
    String hash =
        MybatisMcpConnectionStore.hash(JsonUtils.toCanonicalJson(List.of(c.id(), tool, args)));
    String contract =
        MybatisMcpConnectionStore.hash(
            JsonUtils.toCanonicalJson(
                List.of(
                    c.profile(), p.getUrl(), p.getTransport(), d.getRisk(), d.getReceiptTool())));
    return McpActionContent.builder()
        .connectionId(c.id())
        .connectionName(c.name())
        .profile(c.profile())
        .tool(tool)
        .risk(d.getRisk())
        .receiptTool(d.getReceiptTool())
        .catalogHash(MybatisMcpConnectionStore.hash(c.catalog()))
        .contractHash(contract)
        .resourceId((String) args.get(McpActionPolicy.FIELD_RESOURCE_ID))
        .baseRevision(((Number) args.get(McpActionPolicy.FIELD_BASE_REVISION)).longValue())
        .arguments(args)
        .inputHash(hash)
        .build();
  }

  public ExternalReceipt perform(
      McpConnectionData c,
      McpActionContent action,
      String operation,
      boolean lookup,
      Runnable authorize,
      Runnable dispatched) {
    // 1. 审批内容必须仍与当前连接和部署契约完全一致，不能在执行时替换参数。
    if (!action.equals(gateway.actionContent(c, action.tool(), action.arguments()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 写入使用原批准参数；核实仅携带原操作标识与输入指纹，绝不重发写入。
    LinkedHashMap<String, Object> args = new LinkedHashMap<String, Object>();
    if (!lookup) {
      args.putAll(action.arguments());
    }
    args.put(McpActionPolicy.FIELD_OPERATION_ID, operation);
    args.put(McpActionPolicy.FIELD_INPUT_HASH, action.inputHash());
    String name = lookup ? action.receiptTool() : action.tool();
    List<McpToolView> catalog = List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class));
    McpToolView tool =
        catalog.stream().filter(t -> t.name().equals(name)).findFirst().orElseThrow();
    // 3. 仅在真实tools/call发送边界回调dispatch；握手和目录请求不能标记为已发送写入。
    try (McpClientWrapper client =
        gateway.open(
            c,
            authorize,
            body -> {
              if (body == null) {
                return;
              }
              Map message = JsonUtils.fromJson(new String(body, StandardCharsets.UTF_8), Map.class);
              if ("tools/call".equals(message.get("method"))
                  && message.get("params") instanceof Map<?, ?> params
                  && name.equals(params.get("name"))
                  && params.get("arguments") instanceof Map<?, ?> arguments
                  && operation.equals(arguments.get(McpActionPolicy.FIELD_OPERATION_ID))) {
                dispatched.run();
              }
            })) {
      authorize.run();
      McpTool nativeTool =
          new McpTool(
              ACTION_TOOL_NAME,
              name,
              "Approved immutable external operation",
              tool.inputSchema(),
              null,
              client,
              Map.of(),
              c.id(),
              lookup);
      ToolUseBlock block =
          ToolUseBlock.builder()
              .id(operation)
              .name(ACTION_TOOL_NAME)
              .input(args)
              .content(JsonUtils.toJson(args))
              .build();
      ToolCallParam call = ToolCallParam.builder().toolUseBlock(block).input(args).build();
      ToolResultBlock result = nativeTool.callAsync(call).block(Duration.ofSeconds(20));
      if (result == null || result.getState() == ToolResultState.ERROR) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      StringBuilder text = new StringBuilder();
      for (ContentBlock output : result.getOutput()) {
        if (!(output instanceof TextBlock t)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        text.append(t.getText());
      }
      if (text.length() > 16384) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      // 4. 正式回执必须匹配原操作、输入、资源和基准修订，远端成功文本不能替代回执。
      ExternalReceipt receipt = JsonUtils.fromJson(text.toString(), ExternalReceipt.class);
      McpActionPolicy.receipt(
          receipt, operation, action.inputHash(), action.resourceId(), action.baseRevision());
      return receipt;
    } catch (BusinessException e) {
      throw e;
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  public String query(
      McpConnectionData connection, McpToolView tool, ToolCallParam param, Runnable authorize) {
    // 1. 本地部署ACL与冻结目录必须同时判为只读。
    if (!gateway.profile(connection.profile()).getReadTools().contains(tool.name())
        || !McpToolRisk.READ.getCode().equals(tool.risk())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    try (McpClientWrapper client = gateway.open(connection, authorize)) {
      authorize.run();
      McpTool nativeTool =
          new McpTool(
              "connection_query",
              tool.name(),
              "Deployment approved read-only query",
              tool.inputSchema(),
              null,
              client,
              Map.of(),
              connection.id(),
              true);
      ToolResultBlock result = nativeTool.callAsync(param).block(Duration.ofSeconds(20));
      if (result == null || result.getState() == ToolResultState.ERROR) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      // 2. 仅接受有界纯文字结果，拒绝远端文件、图片或其他隐式能力。
      ArrayList<String> parts = new ArrayList<String>();
      for (ContentBlock block : result.getOutput()) {
        if (!(block instanceof TextBlock text)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        parts.add(text.getText());
      }
      String text = String.join("\n", parts);
      ResearchPolicy.materialBytes(text);
      return text;
    } catch (BusinessException e) {
      throw e;
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }
}
