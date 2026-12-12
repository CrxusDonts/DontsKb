package com.donts.backend.agent.infrastructure.engine.mcp;

import com.donts.backend.agent.application.mcp.dto.McpToolCatalog;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.infrastructure.engine.ToolRanking;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.json.JsonUtils;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import org.apache.commons.lang3.StringUtils;

/** 从本轮已授权 MCP 范围内按意图与读写分类选取少量完整的原生工具 Schema（总响应 ≤ 16 KiB）。 */
final class McpToolDiscovery {
  /** 每次最多返回的原生工具 Schema 数量。 */
  private static final int MAX_ITEMS = 5;

  /** 写入操作类型编码。 */
  private static final String KIND_ACTION = "action";

  /** 只读查询类型编码。 */
  private static final String KIND_READ = "read";

  private McpToolDiscovery() {}

  /** 在已核验的定义中匹配名称、关键词和操作类型。 */
  static List<Map<String, Object>> find(
      String rawQuery, String kind, List<McpToolCatalog> catalogs) {
    String cleanQuery = StringUtils.stripToNull(rawQuery);
    String normalized = cleanQuery == null ? "" : normalized(cleanQuery);
    List<String> terms = ToolRanking.terms(normalized).stream().limit(12).toList();
    List<Candidate> candidates = new ArrayList<>();
    for (McpToolCatalog connection : catalogs) {
      for (McpToolView tool : connection.tools()) {
        if (!matchesKind(tool, kind)) {
          continue;
        }
        int score = normalized.isEmpty() ? 1 : score(tool, normalized, terms);
        if (score > 0) {
          candidates.add(new Candidate(connection, tool, score));
        }
      }
    }
    candidates.sort(
        Comparator.comparingInt(Candidate::score)
            .reversed()
            .thenComparing(c -> c.connection().id())
            .thenComparing(c -> c.tool().name()));
    if (candidates.stream()
        .anyMatch(candidate -> normalized(candidate.tool().name()).equals(normalized))) {
      candidates.removeIf(candidate -> !normalized(candidate.tool().name()).equals(normalized));
    }
    return select(candidates);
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

  private static List<Map<String, Object>> select(List<Candidate> candidates) {
    List<Map<String, Object>> rows = new ArrayList<>();
    for (Candidate candidate : candidates) {
      if (rows.size() == MAX_ITEMS) {
        break;
      }
      McpToolCatalog connection = candidate.connection();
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
   * @param connection 已校验连接元数据
   * @param tool 匹配的工具定义
   * @param score 意图相关度分值
   */
  private record Candidate(McpToolCatalog connection, McpToolView tool, int score) {}
}
