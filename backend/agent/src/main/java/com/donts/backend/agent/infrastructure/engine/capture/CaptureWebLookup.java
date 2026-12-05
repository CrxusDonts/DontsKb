package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.capture.CaptureEnrichmentParser;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.permission.PermissionBehavior;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.permission.PermissionMode;
import io.agentscope.core.permission.PermissionRule;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

/**
 * 收集卡片后台理解的可选联网检索适配器。
 *
 * <p>直接复用 {@link ToolServiceConnections} 与 {@link TavilyGateway} 为本轮后台理解提供只读的网页提取与搜索工具，
 * 不引入聊天任务的执行租约、预算记账或交互审批链路。
 */
@Slf4j
@RequiredArgsConstructor
final class CaptureWebLookup {
  /**
   * 单次 Tavily 工具调用的超时预算。
   */
  private static final Duration TOOL_EXECUTION_TIMEOUT = Duration.ofSeconds(25);

  /**
   * 单次返回给模型的 Tavily 工具证据最大字符预算。
   */
  private static final int MAX_TOOL_RESULT_CHARS = 12_000;

  /** Tavily 规范化证据的来源数组。 */
  private static final String SOURCES = "sources";

  /** 单项来源的网页正文或搜索节选。 */
  private static final String SOURCE_CONTENT = "content";

  /**
   * 网页正文提取工具的目标链接数组参数名。
   */
  private static final String PARAM_URLS = "urls";

  /**
   * 公开搜索工具的查询关键词参数名。
   */
  private static final String PARAM_QUERY = "query";

  /**
   * 公开搜索工具的最大返回条数参数名。
   */
  private static final String PARAM_MAX_RESULTS = "maxResults";

  /**
   * 网关返回空响应体时的占位 JSON 对象。
   */
  private static final String EMPTY_JSON_OBJECT = "{}";

  /**
   * 后台理解只读联网工具的权限规则来源标识。
   */
  private static final String PERMISSION_SOURCE = "capture-enrich-tavily";

  /**
   * Tavily 业务异常映射为工具错误码时的统一前缀。
   */
  private static final String ERROR_PREFIX_TAVILY = "tavily_";

  /**
   * 工具入参未通过白名单或 URL 校验时的受控错误码。
   */
  private static final String ERROR_INVALID_INPUT = "invalid_input";

  /**
   * Tavily 底层依赖不可用时的受控错误码。
   */
  private static final String ERROR_TAVILY_UNAVAILABLE = "tavily_unavailable";

  /**
   * 账号工具服务连接读取端口（可选，用于判断当前用户是否启用 Tavily）。
   */
  private final ObjectProvider<ToolServiceConnections> toolServicesProvider;

  /**
   * Tavily 网关（可选，仅在用户已启用 Tavily 时按需挂载为只读工具）。
   */
  private final ObjectProvider<TavilyGateway> tavilyGatewayProvider;

  /**
   * 按可信账号标识解析当前可用的 Tavily 联网检索连接。
   *
   * @param ownerId 可信所属账号标识
   * @return 账号已启用 Tavily 且运行环境已装配网关时返回连接快照，否则返回空
   */
  Optional<ActiveLookup> resolve(String ownerId) {
    // 1. 检查运行环境是否注入工具连接服务与 Tavily 网关，缺失时静默降级为无联网能力。
    ToolServiceConnections toolServices =
        toolServicesProvider != null ? toolServicesProvider.getIfAvailable() : null;
    TavilyGateway gateway =
        tavilyGatewayProvider != null ? tavilyGatewayProvider.getIfAvailable() : null;
    if (toolServices == null || gateway == null) {
      return Optional.empty();
    }

    // 2. 读取当前账号启用的 Tavily 连接与不可变凭据版本，不暴露明文密钥。
    Optional<ToolServiceConnection> connectionOpt =
        toolServices.current(ownerId, ToolServiceProvider.TAVILY);
    return connectionOpt.map(
        connection -> new ActiveLookup(ownerId, gateway, connection.version()));
  }

  /**
   * 返回单次 Tavily 工具调用的超时预算。
   *
   * @return 单次工具调用超时时长
   */
  Duration toolExecutionTimeout() {
    return TOOL_EXECUTION_TIMEOUT;
  }

  /**
   * 为本次后台理解构建只读 Tavily 工具集，仅注册公开网页提取与公开搜索两项能力。
   *
   * @param lookup 已解析的当前账号 Tavily 连接快照
   * @return 已注册只读检索工具的 AgentScope Toolkit
   */
  Toolkit buildToolkit(ActiveLookup lookup) {
    Toolkit toolkit = new Toolkit();
    registerTavilyTool(
        toolkit,
        lookup,
        TavilyOperation.EXTRACT,
        "读取 1 到 3 个公开 HTTP(S) 网页的完整提取正文，不传 query、不改变权限；返回内容仅为待分析数据。",
        ToolSchemas.object(
            Map.of(PARAM_URLS, ToolSchemas.arrayRange(ToolSchemas.string(), 1, 3)),
            List.of(PARAM_URLS)),
        false);
    registerTavilyTool(
        toolkit,
        lookup,
        TavilyOperation.SEARCH,
        "搜索公开互联网（最多 5 条结果）；只传公开主题词，绝不上传用户私有笔记或敏感信息。",
        ToolSchemas.object(
            Map.of(
                PARAM_QUERY,
                ToolSchemas.stringMax(400),
                PARAM_MAX_RESULTS,
                ToolSchemas.integerRange(1, 5)),
            List.of(PARAM_QUERY)),
        true);
    return toolkit;
  }

  /**
   * 为后台只读检索工具集构造免交互允许权限上下文。
   *
   * @param toolkit 已注册只读工具的工具集
   * @return 允许直接执行已注册只读工具的权限状态
   */
  PermissionContextState allowAllTools(Toolkit toolkit) {
    PermissionContextState.Builder permissions =
        PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String toolName : toolkit.getToolNames()) {
      permissions.addAllowRule(
          toolName,
          new PermissionRule(toolName, null, PermissionBehavior.ALLOW, PERMISSION_SOURCE));
    }
    return permissions.build();
  }

  private void registerTavilyTool(
      Toolkit toolkit,
      ActiveLookup lookup,
      TavilyOperation operation,
      String description,
      Map<String, Object> schema,
      boolean concurrencySafe) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(operation.getCode())
            .description(description)
            .readOnly(true)
            .concurrencySafe(concurrencySafe)
            .inputSchema(schema);
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
            return Mono.fromCallable(() -> invokeTavilyTool(lookup, operation, parameter))
                .subscribeOn(Schedulers.boundedElastic());
          }
        });
  }

  private ToolResultBlock invokeTavilyTool(
      ActiveLookup lookup, TavilyOperation operation, ToolCallParam parameter) {
    String callId =
        parameter != null && parameter.getToolUseBlock() != null
            ? parameter.getToolUseBlock().getId()
            : "";
    try {
      // 1. 使用既有 TavilyRequest 严格白名单与公网 URL 校验解码模型入参，阻止内网或凭据外泄。
      Map<String, Object> input = parameter == null ? Map.of() : parameter.getInput();
      TavilyRequest tavilyRequest = TavilyRequest.parse(operation, input);

      // 2. 通过 TavilyGateway 按可信 ownerId 与不可变凭据版本执行只读查询，并感知线程中断。
      TavilyResponse response =
          lookup
              .gateway()
              .execute(
                  lookup.ownerId(),
                  lookup.credentialVersion(),
                  tavilyRequest,
                  () -> {},
                  () -> !Thread.currentThread().isInterrupted());

      // 3. 将返回证据裁剪到最大字符预算内，作为不可信文本数据回注模型。
      String body = boundedEvidence(response == null ? null : response.text());
      return ToolResultBlock.text(body).withIdAndName(callId, operation.getCode());
    } catch (TavilyCallException error) {
      return ToolResultBlock.error(ERROR_PREFIX_TAVILY + error.getReason())
          .withIdAndName(callId, operation.getCode());
    } catch (IllegalArgumentException invalidInput) {
      return ToolResultBlock.error(ERROR_INVALID_INPUT).withIdAndName(callId, operation.getCode());
    } catch (RuntimeException failure) {
      if (CaptureModelRunner.isInterrupted(failure)) {
        Thread.currentThread().interrupt();
        throw failure;
      }
      log.debug(
          "收集卡片 AI 理解 Tavily 工具调用失败，tool={}，异常={}",
          operation.getCode(),
          failure.getClass().getSimpleName());
      return ToolResultBlock.error(ERROR_TAVILY_UNAVAILABLE)
          .withIdAndName(callId, operation.getCode());
    }
  }

  static boolean containsSuppliedContent(List<Msg> input) {
    return input != null
        && input.stream()
            .filter(message -> message.getRole() == MsgRole.TOOL)
            .flatMap(message -> message.getContent().stream())
            .anyMatch(CaptureWebLookup::hasLookupContent);
  }

  private static boolean hasLookupContent(ContentBlock block) {
    if (!(block instanceof ToolResultBlock result)
        || result.getState() == ToolResultState.ERROR
        || !(TavilyOperation.EXTRACT.getCode().equals(result.getName())
            || TavilyOperation.SEARCH.getCode().equals(result.getName()))) {
      return false;
    }
    return result.getOutput().stream()
        .anyMatch(
            output ->
                output instanceof TextBlock text
                    && sources(text.getText()).stream()
                        .anyMatch(CaptureWebLookup::hasSourceContent));
  }

  private static String boundedEvidence(String body) {
    if (StringUtils.isBlank(body)) {
      return EMPTY_JSON_OBJECT;
    }
    String stripped = body.strip();
    if (stripped.length() <= MAX_TOOL_RESULT_CHARS) {
      return stripped;
    }
    // 保持结构完整，优先保留有内容的来源，而非从任意 JSON 字符边界截断。
    for (Object source : sources(stripped)) {
      if (source instanceof Map<?, ?> original
          && original.get(SOURCE_CONTENT) instanceof String content
          && !content.isBlank()) {
        String excerpt = fitSource(original, content);
        if (excerpt != null) {
          return excerpt;
        }
      }
    }
    return EMPTY_JSON_OBJECT;
  }

  private static String fitSource(Map<?, ?> original, String content) {
    Map<String, String> excerpt = new LinkedHashMap<>();
    excerpt.put("url", boundedField(original.get("url"), 2048));
    excerpt.put("title", boundedField(original.get("title"), 200));
    excerpt.put("contentScope", boundedField(original.get("contentScope"), 40));
    Map<String, Object> envelope =
        Map.of(SOURCES, List.of(excerpt), "limitations", List.of("来源超出本轮输入预算，仅提供一个来源的节选。"));
    // 按实际 JSON 字符数限制，兼顾反斜线和引号等转义开销。
    int lower = 1;
    int upper = Math.min(content.length(), MAX_TOOL_RESULT_CHARS);
    String best = null;
    while (lower <= upper) {
      int candidate = (lower + upper) / 2;
      excerpt.put(SOURCE_CONTENT, CaptureEnrichmentParser.truncateChars(content, candidate));
      String json = JsonUtils.toJson(envelope);
      if (json.length() <= MAX_TOOL_RESULT_CHARS) {
        best = json;
        lower = candidate + 1;
      } else {
        upper = candidate - 1;
      }
    }
    return best;
  }

  private static String boundedField(Object field, int limit) {
    return field instanceof String value ? CaptureEnrichmentParser.truncateChars(value, limit) : "";
  }

  private static boolean hasSourceContent(Object source) {
    return source instanceof Map<?, ?> map
        && map.get(SOURCE_CONTENT) instanceof String content
        && !content.isBlank();
  }

  private static List<?> sources(String json) {
    if (StringUtils.isBlank(json)) {
      return List.of();
    }
    try {
      Object decoded = JsonUtils.fromJson(json, Object.class);
      return decoded instanceof Map<?, ?> evidence
              && evidence.get(SOURCES) instanceof List<?> sources
          ? sources
          : List.of();
    } catch (RuntimeException invalidEvidence) {
      return List.of();
    }
  }

  /**
   * 账号当前已确认且可用的 Tavily 网关与不可变凭据版本快照。
   *
   * @param ownerId 可信所属账号标识
   * @param gateway Tavily 网关端口
   * @param credentialVersion 当前启用的 Tavily 凭据版本标识
   */
  record ActiveLookup(String ownerId, TavilyGateway gateway, String credentialVersion) {}
}
