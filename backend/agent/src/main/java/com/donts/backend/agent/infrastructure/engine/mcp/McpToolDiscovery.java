package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.tool.ToolCallParam;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.BiFunction;
import java.util.regex.Pattern;

/** 从本轮授权范围内按意图选取少量完整的原生工具定义。 */
final class McpToolDiscovery {
  /** 语义检索词或远端工具名称。 */
  private static final String QUERY = "query";

  /** 可选的可信解析对象标识。 */
  private static final String CONNECTION = "connectionId";

  /** 每次最多提供五个 schema。 */
  private static final int MAX_ITEMS = 5;

  /** 工具定义响应的总字节预算。 */
  private static final int MAX_BYTES = 16384;

  /** 支持自然词与远端下划线工具名。 */
  private static final Pattern TERMS = Pattern.compile("[\\p{L}\\p{N}]+");

  private McpToolDiscovery() {}

  static Map<String, Object> schema() {
    return ToolSchemas.object(
        Map.of(QUERY, ToolSchemas.stringRange(1, 200), CONNECTION, ToolSchemas.stringMax(80)),
        List.of(QUERY));
  }

  static String find(
      ToolCallParam call,
      List<McpScope> scopes,
      BiFunction<String, String, McpConnectionData> resolve,
      boolean write) {
    Object rawQuery = call.getInput().get(QUERY);
    Object filter = call.getInput().get(CONNECTION);
    if (!(rawQuery instanceof String query)
        || query.isBlank()
        || query.length() > 200
        || filter != null && !(filter instanceof String)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = normalized(query.strip());
    List<String> terms =
        TERMS.matcher(normalized).results().map(m -> m.group()).limit(12).distinct().toList();
    List<Candidate> candidates = new ArrayList<>();
    Set<List<String>> seen = new HashSet<>();
    Map<String, Map<String, McpToolView>> catalogs = new HashMap<>();
    for (McpScope scope : scopes) {
      if (filter != null && !filter.equals(scope.connectionId())
          || !seen.add(List.of(scope.connectionId(), scope.toolName()))) {
        continue;
      }
      try {
        Map<String, McpToolView> catalog =
            catalogs.computeIfAbsent(
                scope.connectionId(), id -> index(resolve.apply(id, scope.toolName())));
        McpToolView tool = catalog.get(scope.toolName());
        if (tool == null
            || McpToolRisk.DENIED.getCode().equals(tool.risk())
            || write == McpToolRisk.READ.getCode().equals(tool.risk())) {
          continue;
        }
        int score = score(tool, normalized, terms);
        if (score > 0) {
          candidates.add(new Candidate(scope, tool, score));
        }
      } catch (BusinessException denied) {
        if (denied.getCode() == ErrorCode.AGENT_LEASE_LOST
            || denied.getCode() == ErrorCode.UNAUTHENTICATED) {
          throw denied;
        }
      }
    }
    candidates.sort(
        Comparator.comparingInt(Candidate::score)
            .reversed()
            .thenComparing(c -> c.scope().connectionId())
            .thenComparing(c -> c.tool().name()));
    return select(candidates, resolve);
  }

  private static Map<String, McpToolView> index(McpConnectionData connection) {
    Map<String, McpToolView> index = new HashMap<>();
    for (McpToolView tool : JsonUtils.fromJson(connection.catalog(), McpToolView[].class)) {
      index.put(tool.name(), tool);
    }
    return index;
  }

  private static String select(
      List<Candidate> candidates, BiFunction<String, String, McpConnectionData> resolve) {
    List<Map<String, Object>> rows = new ArrayList<>();
    for (Candidate candidate : candidates) {
      if (rows.size() == MAX_ITEMS) {
        break;
      }
      McpScope scope = candidate.scope();
      McpConnectionData connection;
      try {
        connection = resolve.apply(scope.connectionId(), scope.toolName());
      } catch (BusinessException denied) {
        if (denied.getCode() == ErrorCode.AGENT_LEASE_LOST
            || denied.getCode() == ErrorCode.UNAUTHENTICATED) {
          throw denied;
        }
        continue;
      }
      McpToolView tool = candidate.tool();
      rows.add(
          Map.of(
              CONNECTION,
              connection.id(),
              "connectionName",
              connection.name(),
              "toolName",
              tool.name(),
              "description",
              Objects.toString(tool.description(), ""),
              "risk",
              tool.risk(),
              "inputSchema",
              tool.inputSchema()));
      if (JsonUtils.toJson(rows).getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
        rows.removeLast();
      }
    }
    return JsonUtils.toJson(rows);
  }

  private static int score(McpToolView tool, String intent, List<String> terms) {
    String name = normalized(tool.name());
    if (name.equals(intent)) {
      return 1000;
    }
    String description = normalized(tool.description());
    return terms.stream()
        .mapToInt(term -> name.contains(term) ? 5 : description.contains(term) ? 1 : 0)
        .sum();
  }

  private static String normalized(String value) {
    return value == null ? "" : value.toLowerCase(Locale.ROOT).replace('_', ' ');
  }

  /**
   * @param scope 来源任务授权
   * @param tool 冻结并匹配的工具
   * @param score 意图相关度
   */
  private record Candidate(McpScope scope, McpToolView tool, int score) {}
}
