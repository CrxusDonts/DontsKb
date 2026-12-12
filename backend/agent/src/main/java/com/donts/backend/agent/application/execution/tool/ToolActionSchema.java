package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.domain.task.model.ReadOnlyPolicy;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;
import java.util.function.Function;

/** 复用每个工具已有的字段定义，按动作限制可用字段。模型与分派器共享同一张参数表。 */
public final class ToolActionSchema {
  /** 选择动作的公共字段。 */
  private static final String ACTION = "action";

  /** 各动作的字段约束，注册顺序用于确定性地生成模型说明。 */
  private final Map<String, Rule> rules = new LinkedHashMap<>();

  /** 声明一个动作；同组内参数的顺序用于生成模型可读的签名。 */
  public ToolActionSchema action(String name, List<String> required, String... optional) {
    if (rules.putIfAbsent(name, new Rule(List.copyOf(required), List.of(optional))) != null) {
      throw new IllegalStateException("重复的工具动作 " + name);
    }
    return this;
  }

  /** 为可按动作限制访问的工具构建完整和只读两个视图。 */
  public Views build(String tool, Map<String, Object> fields) {
    Map<String, Rule> queries = new LinkedHashMap<>(rules);
    queries.keySet().retainAll(ReadOnlyPolicy.actions(tool));
    if (queries.isEmpty() || !queries.keySet().equals(ReadOnlyPolicy.actions(tool))) {
      throw new IllegalStateException("查询动作与工具定义不符 " + tool);
    }
    Set<String> names = queries.keySet();
    return new Views(
        compile(fields, rules, names, Function.identity()),
        compile(fields, queries, names, Function.identity()));
  }

  /**
   * 两种视图采用相同的字段约束和解码逻辑。
   *
   * @param full 完整动作定义
   * @param queries 只读任务可见的查询动作定义
   */
  public record Views(
      ToolInputSchema<Map<String, Object>> full, ToolInputSchema<Map<String, Object>> queries) {
    /** 由已冻结的执行权限选择视图。 */
    public ToolInputSchema<Map<String, Object>> select(boolean readOnly) {
      return readOnly ? queries : full;
    }
  }

  /** 整个工具一起准入时只生成一个视图。查询标注用于解释动作，不授予只读任务访问权。 */
  public <I> ToolInputSchema<I> compile(
      Map<String, Object> fields,
      Set<String> queryNames,
      Function<Map<String, Object>, I> decoder) {
    return compile(fields, rules, queryNames, decoder);
  }

  private static <I> ToolInputSchema<I> compile(
      Map<String, Object> fields,
      Map<String, Rule> actions,
      Set<String> queryNames,
      Function<Map<String, Object>, I> decoder) {
    Map<String, Rule> rules = new LinkedHashMap<>(actions);
    if (!rules.keySet().containsAll(queryNames)) {
      throw new IllegalStateException("未声明的查询动作");
    }
    Map<String, Object> properties = new LinkedHashMap<>();
    StringJoiner reads = new StringJoiner("；", "查询 ", "");
    StringJoiner writes = new StringJoiner("；", "。写入 ", "").setEmptyValue("");
    rules.forEach(
        (name, rule) -> {
          if (!fields.keySet().containsAll(rule.required())
              || !fields.keySet().containsAll(rule.optional())) {
            throw new IllegalStateException("未声明的工具字段 " + name);
          }
          rule.required().forEach(key -> properties.put(key, fields.get(key)));
          rule.optional().forEach(key -> properties.put(key, fields.get(key)));
          StringJoiner group = queryNames.contains(name) ? reads : writes;
          group.add(ToolSchemas.signature(name, rule.required(), rule.optional()));
        });
    properties.put(
        ACTION,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.copyOf(rules.keySet())), "? 表示可选。" + reads + writes));
    return ToolInputSchema.object(
        properties,
        List.of(ACTION),
        args -> {
          if (!(args.get(ACTION) instanceof String name) || !rules.containsKey(name)) {
            throw new IllegalArgumentException("未知动作，请核对 action 枚举。");
          }
          Rule rule = rules.get(name);
          for (String key : rule.required()) {
            if (!args.containsKey(key)) {
              throw new IllegalArgumentException(name + " 缺少 " + key);
            }
          }
          args.forEach(
              (key, value) -> {
                if (!ACTION.equals(key)) {
                  if (!rule.required().contains(key) && !rule.optional().contains(key)) {
                    throw new IllegalArgumentException(name + " 不支持 " + key);
                  }
                  validateField(key, value, (Map<?, ?>) properties.get(key));
                }
              });
          return decoder.apply(args);
        });
  }

  private static void validateField(String key, Object value, Map<?, ?> schema) {
    boolean valid =
        switch ((String) schema.get("type")) {
          case "integer" -> validInteger(value, schema);
          case "boolean" -> value instanceof Boolean;
          case "array" ->
              value instanceof List<?> values
                  && (!(schema.get("minItems") instanceof Integer min) || values.size() >= min)
                  && (!(schema.get("maxItems") instanceof Integer max) || values.size() <= max)
                  && values.stream()
                      .allMatch(item -> validString(item, (Map<?, ?>) schema.get("items")));
          case "string" -> validString(value, schema);
          default -> false;
        };
    if (!valid) {
      throw new IllegalArgumentException("请核对字段 " + key + " 的类型、范围或枚举值。");
    }
  }

  private static boolean validString(Object value, Map<?, ?> schema) {
    if (!(value instanceof String text) || text.isBlank()) {
      return false;
    }
    String trimmed = text.strip();
    return (!(schema.get("minLength") instanceof Integer min)
            || trimmed.codePointCount(0, trimmed.length()) >= min)
        && (!(schema.get("maxLength") instanceof Integer max)
            || text.codePointCount(0, text.length()) <= max)
        && (!(schema.get("enum") instanceof List<?> options) || options.contains(text));
  }

  private static boolean validInteger(Object value, Map<?, ?> schema) {
    if (!(value instanceof Number n)) {
      return false;
    }
    try {
      long number = new BigDecimal(n.toString()).longValueExact();
      return (!(schema.get("minimum") instanceof Integer min) || number >= min)
          && (!(schema.get("maximum") instanceof Integer max) || number <= max);
    } catch (NumberFormatException | ArithmeticException invalid) {
      return false;
    }
  }

  /**
   * 动作所需的参数集合。
   * @param required 必填参数名
   * @param optional 可选参数名
   */
  private record Rule(List<String> required, List<String> optional) {}
}
