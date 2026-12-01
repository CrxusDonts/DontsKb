package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.model.ExternalReceiptStatus;
import com.donts.backend.agent.domain.mcp.model.McpToolResult;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnectionStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.modelcontextprotocol.spec.McpSchema;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;

/** 按冻结标准协议执行只读查询或一次已批准写入。 */
@RequiredArgsConstructor
final class ActionExecutor {
  /** 已配置端点、安全传输、真实派发边界及协议握手。 */
  private final McpGateway gateway;

  public McpActionContent actionContent(
      McpConnectionData c, String tool, Map<String, Object> args) {
    McpActionPolicy.arguments(args);
    if (JsonUtils.toJson(args).getBytes(StandardCharsets.UTF_8).length > 12288) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    McpToolView definition = definition(c, tool);
    McpToolRisk risk = McpToolRisk.fromCode(definition.risk());
    if (risk == McpToolRisk.READ || risk == McpToolRisk.DENIED) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Profile profile = gateway.profile(c);
    String inputHash = hash(List.of(c.id(), tool, args));
    String contract =
        hash(
            List.of(
                c.profile(),
                profile.getUrl(),
                profile.getTransport(),
                Objects.toString(c.authMode(), ""),
                definition));
    return McpActionContent.builder()
        .connectionId(c.id())
        .connectionName(c.name())
        .profile(c.profile())
        .tool(tool)
        .risk(definition.risk())
        .catalogHash(MybatisMcpConnectionStore.hash(c.catalog()))
        .contractHash(contract)
        .arguments(args)
        .inputHash(inputHash)
        .build();
  }

  public ExternalReceipt perform(
      McpConnectionData c,
      McpActionContent action,
      String operation,
      Runnable authorize,
      Runnable dispatched) {
    if (!action.equals(actionContent(c, action.tool(), action.arguments()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    AtomicBoolean sent = new AtomicBoolean();
    try (McpClientWrapper client =
        gateway.open(c, authorize, body -> trackCall(body, action, sent, dispatched))) {
      authorize.run();
      McpSchema.CallToolResult result = call(client, action.tool(), action.arguments());
      // 原生工具错误不能排除已产生副作用，因此交给外部执行器保持未知。
      McpToolResult safe = GitHubIssueReceiptLink.project(action, project(result));
      return ExternalReceipt.builder()
          .operationId(operation)
          .status(ExternalReceiptStatus.APPLIED.getCode())
          .inputHash(action.inputHash())
          .targetId(c.id())
          .revision(0L)
          .resultHash(hash(safe))
          .result(safe)
          .build();
    } catch (BusinessException denied) {
      throw denied;
    } catch (RuntimeException failure) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  public String query(
      McpConnectionData connection, McpToolView tool, ToolCallParam param, Runnable authorize) {
    if (!McpToolRisk.READ.getCode().equals(tool.risk())
        || !trustedRead(connection, tool.name())
        || !tool.equals(definition(connection, tool.name()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    try (McpClientWrapper client = gateway.open(connection, authorize)) {
      authorize.run();
      McpToolResult result = project(call(client, tool.name(), param.getInput()));
      String text =
          result.structuredContent() == null && result.resources().isEmpty()
              ? String.join("\n", result.text())
              : JsonUtils.toJson(result);
      ResearchPolicy.materialBytes(text);
      return text;
    } catch (BusinessException denied) {
      throw denied;
    } catch (RuntimeException failure) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  private boolean trustedRead(McpConnectionData connection, String name) {
    if (McpGateway.GITHUB.equals(connection.profile())) {
      return GitHubToolRisk.classify(name) == McpToolRisk.READ;
    }
    return gateway.profile(connection).getReadTools().contains(name);
  }

  private static McpSchema.CallToolResult call(
      McpClientWrapper client, String name, Map<String, Object> arguments) {
    McpSchema.CallToolResult result =
        client.callTool(name, arguments).block(Duration.ofSeconds(20));
    if (result == null || Boolean.TRUE.equals(result.isError())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return result;
  }

  private static void trackCall(
      byte[] bytes, McpActionContent action, AtomicBoolean sent, Runnable dispatched) {
    if (bytes == null) {
      return;
    }
    Map<?, ?> message = JsonUtils.fromJson(new String(bytes, StandardCharsets.UTF_8), Map.class);
    if (!"tools/call".equals(message.get("method"))) {
      return;
    }
    if (!(message.get("params") instanceof Map<?, ?> parameters)
        || !action.tool().equals(parameters.get("name"))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Object raw = parameters.get("arguments");
    Object arguments = raw == null ? Map.of() : raw;
    if (!(arguments instanceof Map<?, ?>)
        || !action
            .inputHash()
            .equals(hash(List.of(action.connectionId(), action.tool(), arguments)))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!sent.compareAndSet(false, true)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    dispatched.run();
  }

  private static McpToolResult project(McpSchema.CallToolResult result) {
    List<String> text = new ArrayList<>();
    List<McpToolResult.ResourceLink> links = new ArrayList<>();
    if (result.content() != null) {
      for (McpSchema.Content item : result.content()) {
        if (item instanceof McpSchema.TextContent block && block.text() != null) {
          text.add(TraceText.scrub(block.text()));
        } else if (item instanceof McpSchema.ResourceLink link && link.uri() != null) {
          links.add(
              new McpToolResult.ResourceLink(
                  TraceText.scrub(link.uri()),
                  TraceText.scrub(link.name()),
                  TraceText.scrub(link.title())));
        }
      }
    }
    Object structured =
        result.structuredContent() == null ? null : TraceText.clean(result.structuredContent());
    McpToolResult safe = new McpToolResult(text, links, structured);
    if (JsonUtils.toJson(safe).getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return safe;
  }

  private static McpToolView definition(McpConnectionData c, String tool) {
    List<McpToolView> catalog = List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class));
    return catalog.stream()
        .filter(t -> t.name().equals(tool))
        .findFirst()
        .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
  }

  private static String hash(Object value) {
    return MybatisMcpConnectionStore.hash(JsonUtils.toCanonicalJson(value));
  }
}
