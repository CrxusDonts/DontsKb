package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.WriteTool;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.agent.infrastructure.mcp.transport.BoundedMcpHttpClient;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnections;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.mcp.McpAsyncClientWrapper;
import io.agentscope.core.tool.mcp.McpClientWrapper;
import io.agentscope.core.tool.mcp.McpTool;
import io.modelcontextprotocol.client.McpAsyncClient;
import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.transport.HttpClientSseClientTransport;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.spec.McpClientTransport;
import io.modelcontextprotocol.spec.McpSchema.ClientCapabilities;
import io.modelcontextprotocol.spec.McpSchema.Implementation;
import io.modelcontextprotocol.spec.McpSchema.JsonSchema;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class McpGateway {
  /**
   * 部署ACL批准的只读风险编码。
   */
  private static final String READ = "read";

  /**
   * 当前协议中表示拒绝访问或未获授权的稳定编码。
   */
  private static final String DENIED = "denied";

  /**
   * 远程幂等操作标识的协议字段名，由服务端生成。
   */
  private static final String OPERATION_ID = "operationId";

  /**
   * 本模块的服务端配置，模型和工具不能改写。
   */
  private final McpProperties properties;

  public McpProperties.Profile profile(String id) {
    Profile p = properties.getProfiles().get(id);
    if (p == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    McpEndpointPolicy.parse(p.getUrl(), p.isAllowLoopbackHttp());
    return p;
  }

  private McpClientWrapper open(McpConnectionData connection, Runnable authorize) {
    return open(connection, authorize, body -> {});
  }

  private McpClientWrapper open(
      McpConnectionData connection, Runnable authorize, Consumer<byte[]> dispatch) {
    // 1. 从部署配置选定端点与安全HTTP边界；不接受模型指定的任意URL。
    Profile p = profile(connection.profile());
    URI uri = URI.create(p.getUrl());
    HttpClient.Builder httpBuilder =
        BoundedMcpHttpClient.builder(uri, p.isAllowLoopbackHttp(), authorize, dispatch);
    McpClientTransport transport;
    // 2. 仅在本次真实请求构造时解密并附加Bearer凭据，不传播到工具参数或上下文。
    Consumer<HttpRequest.Builder> headers =
        request -> {
          request.timeout(Duration.ofSeconds(20));
          String credential =
              new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion())
                  .decrypt(connection.ownerId(), connection.id(), connection.credential());
          if (credential != null) {
            request.header("Authorization", "Bearer " + credential);
          }
        };
    String origin = uri.getScheme() + "://" + uri.getRawAuthority();
    if (p.getTransport().equals("streamable-http")) {
      transport =
          HttpClientStreamableHttpTransport.builder(origin)
              .endpoint(uri.getRawPath())
              .clientBuilder(httpBuilder)
              .customizeRequest(headers)
              .openConnectionOnStartup(false)
              .resumableStreams(false)
              .build();
    } else if (p.getTransport().equals("sse")) {
      transport =
          HttpClientSseClientTransport.builder(origin)
              .sseEndpoint(uri.getRawPath())
              .clientBuilder(httpBuilder)
              .customizeRequest(headers)
              .build();
    } else {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 3. 显式限定初始化与请求时限，包装关闭时同时释放底层HTTP资源。
    McpAsyncClient nativeClient =
        McpClient.async(transport)
            .requestTimeout(Duration.ofSeconds(15))
            .initializationTimeout(Duration.ofSeconds(10))
            .clientInfo(new Implementation("dontskb-agent", "DontsKb Agent", "1"))
            .capabilities(ClientCapabilities.builder().build())
            .build();
    McpAsyncClientWrapper wrapper =
        new McpAsyncClientWrapper("dontskb-" + connection.id(), nativeClient) {
          @Override
          public void close() {
            nativeClient.close();
            BoundedMcpHttpClient.release(httpBuilder);
          }
        };
    wrapper.setPropagateMeta(false);
    try {
      wrapper.initialize().block(Duration.ofSeconds(15));
      return wrapper;
    } catch (RuntimeException e) {
      wrapper.close();
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  public List<McpToolView> catalog(McpConnectionData connection, Runnable authorize) {
    try (McpClientWrapper client = open(connection, authorize)) {
      // 1. 读取有界工具目录，远端schema和描述仅作为数据。
      List<Tool> remote = client.listTools().block(Duration.ofSeconds(15));
      if (remote == null || remote.size() > 20) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      // 2. 风险由部署ACL决定，远端readOnlyHint不能授予只读权限。
      Profile profile = profile(connection.profile());
      ArrayList<McpToolView> result = new ArrayList<McpToolView>();
      for (Tool tool : remote) {
        if (tool.name() == null
            || tool.name().length() > 200
            || tool.description() != null && tool.description().length() > 2000) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        Map<String, Object> schema = schema(tool.inputSchema());
        String risk =
            profile.getReadTools().contains(tool.name())
                ? READ
                : profile.getWriteTools().containsKey(tool.name())
                    ? profile.getWriteTools().get(tool.name()).getRisk()
                    : profile.getToolRisks().getOrDefault(tool.name(), DENIED);
        if (!Set.of(READ, "low", "content", "high", DENIED).contains(risk)) {
          risk = DENIED;
        }
        // 只读权限仅来自专用部署白名单，远端元数据和风险标注不能扩大权限。
        if (risk.equals(READ) && !profile.getReadTools().contains(tool.name())) {
          risk = DENIED;
        }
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
          new McpConnectionData(
              connection.id(),
              connection.ownerId(),
              connection.name(),
              connection.profile(),
              connection.credential(),
              JsonUtils.toJson(result),
              connection.revision(),
              connection.testedAt(),
              connection.errorCode(),
              connection.revokedAt(),
              connection.fingerprint());
      // 3. 只有具备完整写入与回执契约的工具才标识为可申请审批。
      ArrayList<McpToolView> decorated = new ArrayList<McpToolView>();
      for (McpToolView t : result) {
        LinkedHashMap<String, Object> fields = new LinkedHashMap<>(t.inputSchema());
        try {
          writeDefinition(catalogConnection, t.name());
          fields.put("x-dontskb-action", true);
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
    Profile p = profile(c.profile());
    WriteTool definition = p.getWriteTools().get(tool);
    if (definition == null
        || !Set.of("low", "content", "high").contains(definition.getRisk())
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
    if (!(entry.inputSchema().get("properties") instanceof Map<?, ?> fields)
        || !fields
            .keySet()
            .containsAll(Set.of(OPERATION_ID, "inputHash", "resourceId", "baseRevision"))
        || catalog.stream()
            .noneMatch(
                t -> t.name().equals(definition.getReceiptTool()) && t.risk().equals(READ))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return definition;
  }

  public McpActionContent actionContent(
      McpConnectionData c, String tool, Map<String, Object> args) {
    // 校验业务参数后绑定目录、部署契约与规范化输入指纹，供审批后逐项复核。
    McpActionPolicy.arguments(args);
    if (JsonUtils.toJson(args).getBytes(StandardCharsets.UTF_8).length > 12288) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    WriteTool d = writeDefinition(c, tool);
    Profile p = profile(c.profile());
    String hash =
        MybatisMcpConnections.hash(JsonUtils.toCanonicalJson(List.of(c.id(), tool, args)));
    String contract =
        MybatisMcpConnections.hash(
            JsonUtils.toCanonicalJson(
                List.of(
                    c.profile(), p.getUrl(), p.getTransport(), d.getRisk(), d.getReceiptTool())));
    return new McpActionContent(
        c.id(),
        c.name(),
        c.profile(),
        tool,
        d.getRisk(),
        d.getReceiptTool(),
        MybatisMcpConnections.hash(c.catalog()),
        contract,
        (String) args.get("resourceId"),
        ((Number) args.get("baseRevision")).longValue(),
        args,
        hash);
  }

  public ExternalReceipt perform(
      McpConnectionData c,
      McpActionContent action,
      String operation,
      boolean lookup,
      Runnable authorize) {
    return perform(c, action, operation, lookup, authorize, () -> {});
  }

  public ExternalReceipt perform(
      McpConnectionData c,
      McpActionContent action,
      String operation,
      boolean lookup,
      Runnable authorize,
      Runnable dispatched) {
    // 1. 审批内容必须仍与当前连接和部署契约完全一致，不能在执行时替换参数。
    if (!action.equals(actionContent(c, action.tool(), action.arguments()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 写入使用原批准参数；核实仅携带原操作标识与输入指纹，绝不重发写入。
    LinkedHashMap<String, Object> args = new LinkedHashMap<String, Object>();
    if (!lookup) {
      args.putAll(action.arguments());
    }
    args.put(OPERATION_ID, operation);
    args.put("inputHash", action.inputHash());
    String name = lookup ? action.receiptTool() : action.tool();
    McpToolView tool =
        List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class)).stream()
            .filter(t -> t.name().equals(name))
            .findFirst()
            .orElseThrow();
    // 3. 仅在真实tools/call发送边界回调dispatch；握手和目录请求不能标记为已发送写入。
    try (McpClientWrapper client =
        open(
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
                  && operation.equals(arguments.get(OPERATION_ID))) {
                dispatched.run();
              }
            })) {
      authorize.run();
      McpTool nativeTool =
          new McpTool(
              "connection_action",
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
              .name("connection_action")
              .input(args)
              .content(JsonUtils.toJson(args))
              .build();
      ToolResultBlock result =
          nativeTool
              .callAsync(ToolCallParam.builder().toolUseBlock(block).input(args).build())
              .block(Duration.ofSeconds(20));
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

  private static Map<String, Object> schema(JsonSchema raw) {
    LinkedHashMap<String, Object> schema = new LinkedHashMap<String, Object>();
    if (raw == null) {
      return schema;
    }
    schema.put("type", raw.type());
    if (raw.properties() != null) {
      schema.put("properties", raw.properties());
    }
    if (raw.required() != null) {
      schema.put("required", raw.required());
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

  public String query(
      McpConnectionData connection, McpToolView tool, ToolCallParam param, Runnable authorize) {
    // 1. 本地部署ACL与冻结目录必须同时判为只读。
    if (!profile(connection.profile()).getReadTools().contains(tool.name())
        || !tool.risk().equals(READ)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    try (McpClientWrapper client = open(connection, authorize)) {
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
