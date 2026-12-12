package com.donts.backend.agent.infrastructure.engine;

import io.agentscope.core.model.ToolSchema;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** 将任务已有工具投影为顺序稳定的模型输入，不修改框架注册表或工具参数。 */
final class ModelToolCatalog {
  private ModelToolCatalog() {}

  static List<ToolSchema> schemas(List<ToolSchema> tools) {
    if (tools == null || tools.isEmpty()) {
      return tools;
    }
    return tools.stream()
        .sorted(Comparator.comparing(ToolSchema::getName))
        .map(ModelToolCatalog::ordered)
        .toList();
  }

  private static ToolSchema ordered(ToolSchema tool) {
    return ToolSchema.builder()
        .name(tool.getName())
        .description(tool.getDescription())
        .strict(tool.getStrict())
        .parameters(orderedFields(tool.getParameters()))
        .outputSchema(tool.getOutputSchema() == null ? null : orderedFields(tool.getOutputSchema()))
        .build();
  }

  private static Map<String, Object> orderedFields(Map<?, ?> fields) {
    Map<String, Object> sorted = new TreeMap<>();
    fields.forEach((key, value) -> sorted.put((String) key, orderedValue(value)));
    return sorted;
  }

  private static Object orderedValue(Object value) {
    // 数组保留作者声明的顺序，尤其是 anyOf、enum 与 required。
    return switch (value) {
      case Map<?, ?> fields -> orderedFields(fields);
      case List<?> items -> items.stream().map(ModelToolCatalog::orderedValue).toList();
      case null, default -> value;
    };
  }
}
