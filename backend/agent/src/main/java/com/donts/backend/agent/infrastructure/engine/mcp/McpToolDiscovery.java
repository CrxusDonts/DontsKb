package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.BiFunction;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;

/** 从本轮已授权 MCP 范围内按意图与读写分类选取少量完整的原生工具 Schema（总响应 ≤ 16 KiB）。 */
final class McpToolDiscovery {
  /** 每次最多返回的原生工具 Schema 数量。 */
  private static final int MAX_ITEMS = 5;

  /** 写入操作类型编码。 */
  private static final String KIND_ACTION = "action";

  /** 只读查询类型编码。 */
  private static final String KIND_READ = "read";

  /** 支持自然词与远端下划线工具名切词。 */
  private static final Pattern TERMS = Pattern.compile("[\\p{L}\\p{N}]+");

  private McpToolDiscovery() {}

  /**
   * 按可选关键词、连接过滤与读写类型从已授权范围内检索匹配工具定义。
   *
   * @param rawQuery 可选检索关键词，为空时按顺序列举已授权工具
   * @param connectionFilter 可选连接 ID 过滤
   * @param kind 过滤类别（all / read / action）
   * @param scopes 当前任务已授权的 MCP 范围列表
   * @param resolveRead 只读工具授权解析器
   * @param resolveAction 写入工具授权解析器
   * @return 符合字节预算的原生工具定义条目列表
   */
  static List<Map<String, Object>> find(
      String rawQuery,
      String connectionFilter,
      String kind,
      List<McpScope> scopes,
      BiFunction<String, String, McpConnectionData> resolveRead,
      BiFunction<String, String, McpConnectionData> resolveAction) {
    String cleanQuery = StringUtils.stripToNull(rawQuery);
    String normalized = cleanQuery == null ? "" : normalized(cleanQuery);
    List<String> terms =
        normalized.isEmpty()
            ? List.of()
            : TERMS.matcher(normalized).results().map(m -> m.group()).limit(12).distinct().toList();
    List<Candidate> candidates = new ArrayList<>();
    Set<List<String>> seen = new HashSet<>();
    Map<String, Map<String, McpToolView>> catalogs = new HashMap<>();

    for (McpScope scope : scopes) {
      if ((connectionFilter != null && !connectionFilter.equals(scope.connectionId()))
          || !seen.add(List.of(scope.connectionId(), scope.toolName()))) {
        continue;
      }
      McpConnectionData resolved = resolveEither(scope, kind, resolveRead, resolveAction);
      if (resolved == null) {
        continue;
      }
      Map<String, McpToolView> catalog =
          catalogs.computeIfAbsent(scope.connectionId(), ignored -> index(resolved));
      McpToolView tool = catalog.get(scope.toolName());
      if (tool == null || !matchesKind(tool, kind)) {
        continue;
      }
      int score = normalized.isEmpty() ? 1 : score(tool, normalized, terms);
      if (score > 0) {
        candidates.add(new Candidate(scope, resolved, tool, score));
      }
    }
    candidates.sort(
        Comparator.comparingInt(Candidate::score)
            .reversed()
            .thenComparing(c -> c.scope().connectionId())
            .thenComparing(c -> c.tool().name()));
    return select(candidates);
  }

  private static McpConnectionData resolveEither(
      McpScope scope,
      String kind,
      BiFunction<String, String, McpConnectionData> resolveRead,
      BiFunction<String, String, McpConnectionData> resolveAction) {
    if (!KIND_ACTION.equals(kind)) {
      McpConnectionData readConn = tryResolve(resolveRead, scope);
      if (readConn != null) {
        return readConn;
      }
    }
    if (!KIND_READ.equals(kind)) {
      return tryResolve(resolveAction, scope);
    }
    return null;
  }

  private static McpConnectionData tryResolve(
      BiFunction<String, String, McpConnectionData> resolver, McpScope scope) {
    if (resolver == null) {
      return null;
    }
    try {
      return resolver.apply(scope.connectionId(), scope.toolName());
    } catch (BusinessException denied) {
      if (denied.getCode() == ErrorCode.AGENT_LEASE_LOST
          || denied.getCode() == ErrorCode.UNAUTHENTICATED) {
        throw denied;
      }
      return null;
    }
  }

  private static boolean matchesKind(McpToolView tool, String kind) {
    if (McpToolRisk.DENIED.getCode().equals(tool.risk())) {
      return false;
    }
    boolean isRead = McpToolRisk.READ.getCode().equals(tool.risk());
    if (KIND_READ.equals(kind)) {
      return isRead;
    }
    if (KIND_ACTION.equals(kind)) {
      return !isRead;
    }
    return true;
  }

  private static Map<String, McpToolView> index(McpConnectionData connection) {
    Map<String, McpToolView> index = new HashMap<>();
    for (McpToolView tool : JsonUtils.fromJson(connection.catalog(), McpToolView[].class)) {
      index.put(tool.name(), tool);
    }
    return index;
  }

  private static List<Map<String, Object>> select(List<Candidate> candidates) {
    List<Map<String, Object>> rows = new ArrayList<>();
    for (Candidate candidate : candidates) {
      if (rows.size() == MAX_ITEMS) {
        break;
      }
      McpConnectionData connection = candidate.connection();
      McpToolView tool = candidate.tool();
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("connectionId", connection.id());
      row.put("connectionName", connection.name());
      row.put("toolName", tool.name());
      row.put("mode", McpToolRisk.READ.getCode().equals(tool.risk()) ? "query" : KIND_ACTION);
      row.put("description", Objects.toString(tool.description(), ""));
      row.put("risk", tool.risk());
      row.put("inputSchema", tool.inputSchema());
      rows.add(row);
      if (Utf8.encodedLength(JsonUtils.toJson(rows)) > BoundedToolOutput.MAX_READ_BYTES) {
        rows.removeLast();
        break;
      }
    }
    return List.copyOf(rows);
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
    return StringUtils.defaultString(value).toLowerCase(Locale.ROOT).replace('_', ' ');
  }

  /**
   * 候选 MCP 工具匹配结果。
   *
   * @param scope 来源任务授权范围
   * @param connection 已校验连接元数据
   * @param tool 匹配的工具定义
   * @param score 意图相关度分值
   */
  private record Candidate(
      McpScope scope, McpConnectionData connection, McpToolView tool, int score) {}
}
