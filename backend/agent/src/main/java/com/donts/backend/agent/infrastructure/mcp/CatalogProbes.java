package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.WriteTool;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;

/**
 * 服务端部署ACL与远程工具目录探测的内部协作者。
 */
@RequiredArgsConstructor
final class CatalogProbes {
  /**
   * 保留公开门面的端点选择、授权回调与动态调用顺序。
   */
  private final McpGateway gateway;

  private static Map<String, Object> schema(JsonSchema raw) {
    LinkedHashMap<String, Object> schema = new LinkedHashMap<String, Object>();
    if (raw == null) {
      return schema;
    }
    schema.put(ToolSchemas.PROP_TYPE, raw.type());
    if (raw.properties() != null) {
      schema.put(ToolSchemas.PROP_PROPERTIES, raw.properties());
    }
    if (raw.required() != null) {
      schema.put(ToolSchemas.PROP_REQUIRED, raw.required());
    }
    if (raw.additionalProperties() != null) {
      schema.put("additionalProperties", raw.additionalProperties());
    }
    if (raw.defs() != null) {
      schema.put("$defs", raw.defs());
    }
    if (raw.definitions() != null) {
      schema.put("definitions", raw.definitions());
    }
    return schema;
  }

  public List<McpToolView> catalog(McpConnectionData connection, Runnable authorize) {
    AtomicBoolean refused = new AtomicBoolean();
    try (McpClientWrapper client =
        gateway.open(
            connection,
            authorize,
            bytes -> {},
            code -> {
              if (code == 401 || code == 403) {
                refused.set(true);
              }
            })) {
      List<Tool> remote = client.listTools().block(Duration.ofSeconds(16));
      if (remote == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      Profile profile = gateway.profile(connection);
      ArrayList<McpToolView> result = new ArrayList<>();
      for (Tool tool : remote) {
        result.add(entry(connection, profile, tool));
      }
      result.sort(Comparator.comparing(McpToolView::name));
      return List.copyOf(result);
    } catch (RuntimeException e) {
      if (refused.get()) {
        throw new RemoteMcpAuthenticationException();
      }
      if (e instanceof BusinessException business) {
        throw business;
      }
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  private static McpToolView entry(McpConnectionData connection, Profile profile, Tool tool) {
    McpToolRisk risk = risk(connection, profile, tool);
    Map<String, Object> schema = schema(tool.inputSchema());
    boolean hinted =
        tool.annotations() != null && Boolean.TRUE.equals(tool.annotations().readOnlyHint());
    return new McpToolView(
        tool.name(),
        tool.description() == null ? "" : tool.description(),
        risk.getCode(),
        hinted,
        schema);
  }

  private static McpToolRisk risk(McpConnectionData connection, Profile profile, Tool tool) {
    if (McpGateway.GITHUB.equals(connection.profile())) {
      return GitHubToolRisk.classify(tool.name());
    }
    if (profile.getReadTools().contains(tool.name())) {
      return McpToolRisk.READ;
    }
    WriteTool configured = profile.getWriteTools().get(tool.name());
    String override =
        configured == null ? profile.getToolRisks().get(tool.name()) : configured.getRisk();
    if (override != null) {
      McpToolRisk risk = McpToolRisk.findByCode(override).orElse(McpToolRisk.DENIED);
      return risk == McpToolRisk.READ ? McpToolRisk.DENIED : risk;
    }
    if (tool.annotations() != null && Boolean.TRUE.equals(tool.annotations().destructiveHint())) {
      return McpToolRisk.HIGH;
    }
    return McpToolRisk.CONTENT;
  }

  public McpProperties.WriteTool writeDefinition(McpConnectionData c, String tool) {
    List<McpToolView> catalog = List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class));
    McpToolView entry =
        catalog.stream()
            .filter(t -> t.name().equals(tool))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
    McpToolRisk risk = McpToolRisk.fromCode(entry.risk());
    if (risk == McpToolRisk.READ || risk == McpToolRisk.DENIED) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    WriteTool result = new WriteTool();
    result.setRisk(risk.getCode());
    return result;
  }
}
