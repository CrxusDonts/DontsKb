package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.WriteTool;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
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
    try (McpClientWrapper client = gateway.open(connection, authorize)) {
      // 1. 读取有界工具目录，远端schema和描述仅作为数据。
      List<Tool> remote = client.listTools().block(Duration.ofSeconds(15));
      if (remote == null || remote.size() > 20) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      // 2. 风险由部署ACL决定，远端readOnlyHint不能授予只读权限。
      Profile profile = gateway.profile(connection.profile());
      ArrayList<McpToolView> result = new ArrayList<McpToolView>();
      for (Tool tool : remote) {
        if (tool.name() == null
            || tool.name().length() > 200
            || tool.description() != null && tool.description().length() > 2000) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        Map<String, Object> schema = schema(tool.inputSchema());
        String rawRisk =
            profile.getReadTools().contains(tool.name())
                ? McpToolRisk.READ.getCode()
                : profile.getWriteTools().containsKey(tool.name())
                    ? profile.getWriteTools().get(tool.name()).getRisk()
                    : profile
                        .getToolRisks()
                        .getOrDefault(tool.name(), McpToolRisk.DENIED.getCode());
        McpToolRisk resolvedRisk = McpToolRisk.findByCode(rawRisk).orElse(McpToolRisk.DENIED);
        // 只读权限仅来自专用部署白名单，远端元数据和风险标注不能扩大权限。
        if (resolvedRisk == McpToolRisk.READ && !profile.getReadTools().contains(tool.name())) {
          resolvedRisk = McpToolRisk.DENIED;
        }
        String risk = resolvedRisk.getCode();
        result.add(
            new McpToolView(
                tool.name(),
                tool.description() == null ? "" : tool.description(),
                risk,
                tool.annotations() != null
                    && Boolean.TRUE.equals(tool.annotations().readOnlyHint()),
                schema));
      }
      if (JsonUtils.toJson(result).getBytes(StandardCharsets.UTF_8).length > 65536) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      McpConnectionData catalogConnection =
          McpConnectionData.builder()
              .id(connection.id())
              .ownerId(connection.ownerId())
              .name(connection.name())
              .profile(connection.profile())
              .credential(connection.credential())
              .catalog(JsonUtils.toJson(result))
              .revision(connection.revision())
              .testedAt(connection.testedAt())
              .errorCode(connection.errorCode())
              .revokedAt(connection.revokedAt())
              .fingerprint(connection.fingerprint())
              .build();
      // 3. 只有具备完整写入与回执契约的工具才标识为可申请审批。
      ArrayList<McpToolView> decorated = new ArrayList<McpToolView>();
      for (McpToolView t : result) {
        LinkedHashMap<String, Object> fields = new LinkedHashMap<>(t.inputSchema());
        try {
          gateway.writeDefinition(catalogConnection, t.name());
          fields.put(McpActionPolicy.ACTION_EXTENSION_KEY, true);
        } catch (BusinessException ignored) {
        }
        decorated.add(
            new McpToolView(t.name(), t.description(), t.risk(), t.readOnlyHint(), fields));
      }
      return List.copyOf(decorated);
    } catch (BusinessException e) {
      throw e;
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  public McpProperties.WriteTool writeDefinition(McpConnectionData c, String tool) {
    // 必须同时满足部署写入配置、原生参数schema和独立只读回执工具契约。
    Profile p = gateway.profile(c.profile());
    WriteTool definition = p.getWriteTools().get(tool);
    if (definition == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<McpToolRisk> risk = McpToolRisk.findByCode(definition.getRisk());
    if (risk.isEmpty()
        || !EnumSet.of(McpToolRisk.LOW, McpToolRisk.CONTENT, McpToolRisk.HIGH).contains(risk.get())
        || p.getReadTools().contains(tool)
        || !p.getReadTools().contains(definition.getReceiptTool())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    List<McpToolView> catalog = List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class));
    McpToolView entry =
        catalog.stream()
            .filter(t -> t.name().equals(tool))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
    if (!(entry.inputSchema().get(ToolSchemas.PROP_PROPERTIES) instanceof Map<?, ?> fields)
        || !fields
            .keySet()
            .containsAll(
                Set.of(
                    McpActionPolicy.FIELD_OPERATION_ID,
                    McpActionPolicy.FIELD_INPUT_HASH,
                    McpActionPolicy.FIELD_RESOURCE_ID,
                    McpActionPolicy.FIELD_BASE_REVISION))
        || catalog.stream()
            .noneMatch(
                t ->
                    t.name().equals(definition.getReceiptTool())
                        && McpToolRisk.READ.getCode().equals(t.risk()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return definition;
  }
}
