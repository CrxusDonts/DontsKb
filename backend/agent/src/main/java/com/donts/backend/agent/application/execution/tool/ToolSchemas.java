package com.donts.backend.agent.application.execution.tool;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 工具 JSON Schema 构造器，统一基础类型与约束字段，避免各工具重复散落协议字面量。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class ToolSchemas {
  /**
   * JSON Schema 类型定义键名。
   */
  public static final String PROP_TYPE = "type";

  /**
   * JSON Schema 对象属性映射键名。
   */
  public static final String PROP_PROPERTIES = "properties";

  /**
   * JSON Schema 必填字段列表键名。
   */
  public static final String PROP_REQUIRED = "required";

  /**
   * JSON Schema 是否允许未声明字段的键名。
   */
  private static final String PROP_ADDITIONAL_PROPERTIES = "additionalProperties";

  /**
   * JSON Schema 对象类型标识。
   */
  private static final String TYPE_OBJECT = "object";

  /**
   * JSON Schema 字符串类型标识。
   */
  private static final String TYPE_STRING = "string";

  /**
   * JSON Schema 整数类型标识。
   */
  private static final String TYPE_INTEGER = "integer";

  /**
   * JSON Schema 布尔类型标识。
   */
  private static final String TYPE_BOOLEAN = "boolean";

  /**
   * JSON Schema 数组类型标识。
   */
  private static final String TYPE_ARRAY = "array";

  /**
   * 构造禁止额外未声明字段的严格对象 Schema。
   *
   * @param properties 字段名到属性 Schema 的映射
   * @param required 必填字段列表
   * @return 严格对象 Schema
   */
  public static Map<String, Object> object(Map<String, Object> properties, List<String> required) {
    return Map.of(
        PROP_TYPE,
        TYPE_OBJECT,
        PROP_PROPERTIES,
        properties,
        PROP_REQUIRED,
        required,
        PROP_ADDITIONAL_PROPERTIES,
        false);
  }

  /**
   * 构造允许额外动态属性的对象 Schema（如 edit_table 语义动作参数）。
   *
   * @param properties 已知属性 Schema 映射
   * @param required 必填字段列表
   * @return 开放属性对象 Schema
   */
  public static Map<String, Object> openObjectWithProperties(
      Map<String, Object> properties, List<String> required) {
    return Map.of(
        PROP_TYPE,
        TYPE_OBJECT,
        PROP_PROPERTIES,
        properties,
        PROP_REQUIRED,
        required,
        PROP_ADDITIONAL_PROPERTIES,
        true);
  }

  /**
   * 构造允许自由结构的通用对象 Schema（如原生块子树或动态扩展字段）。
   *
   * @return 开放对象 Schema
   */
  public static Map<String, Object> openObject() {
    return Map.of(PROP_TYPE, TYPE_OBJECT);
  }

  /**
   * 构造无附加限制的字符串字段 Schema。
   *
   * @return 字符串 Schema
   */
  public static Map<String, Object> string() {
    return Map.of(PROP_TYPE, TYPE_STRING);
  }

  /** 用实际字段表描述一种合法调用组合，可选参数以问号标记。 */
  public static String signature(String name, List<String> required, List<String> optional) {
    StringJoiner arguments = new StringJoiner(",", name + "(", ")");
    required.forEach(arguments::add);
    optional.forEach(key -> arguments.add(key + "?"));
    return arguments.toString();
  }

  /** 在已有字段约束上补充模型填写该参数所需的业务含义。 */
  public static Map<String, Object> described(Map<String, Object> schema, String description) {
    Map<String, Object> field = new HashMap<>(schema);
    field.put("description", description);
    return Map.copyOf(field);
  }

  /**
   * 构造带最大长度约束的字符串字段 Schema。
   *
   * @param maxLength 最大字符或码点长度
   * @return 带最大长度约束的字符串 Schema
   */
  public static Map<String, Object> stringMax(int maxLength) {
    return Map.of(PROP_TYPE, TYPE_STRING, "maxLength", maxLength);
  }

  /**
   * 构造带长度区间约束的字符串字段 Schema。
   *
   * @param minLength 最小长度
   * @param maxLength 最大长度
   * @return 带长度区间约束的字符串 Schema
   */
  public static Map<String, Object> stringRange(int minLength, int maxLength) {
    return Map.of(PROP_TYPE, TYPE_STRING, "minLength", minLength, "maxLength", maxLength);
  }

  /**
   * 构造限定枚举候选值的字符串字段 Schema。
   *
   * @param values 允许的字符串枚举编码列表
   * @return 字符串枚举 Schema
   */
  public static Map<String, Object> stringEnum(List<String> values) {
    return Map.of(PROP_TYPE, TYPE_STRING, "enum", values);
  }

  /**
   * 构造无范围限制的整数字段 Schema。
   *
   * @return 整数 Schema
   */
  public static Map<String, Object> integer() {
    return Map.of(PROP_TYPE, TYPE_INTEGER);
  }

  /**
   * 构造带下界约束的整数字段 Schema。
   *
   * @param minimum 允许的最小整数值
   * @return 带下界约束的整数 Schema
   */
  public static Map<String, Object> integerMin(int minimum) {
    return Map.of(PROP_TYPE, TYPE_INTEGER, "minimum", minimum);
  }

  /**
   * 构造带闭区间上下界约束的整数字段 Schema。
   *
   * @param minimum 允许的最小值
   * @param maximum 允许的最大值
   * @return 带区间约束的整数 Schema
   */
  public static Map<String, Object> integerRange(int minimum, int maximum) {
    return Map.of(PROP_TYPE, TYPE_INTEGER, "minimum", minimum, "maximum", maximum);
  }

  /**
   * 构造布尔字段 Schema。
   *
   * @return 布尔 Schema
   */
  public static Map<String, Object> bool() {
    return Map.of(PROP_TYPE, TYPE_BOOLEAN);
  }

  /**
   * 构造带最大元素数量限制的数组字段 Schema。
   *
   * @param items 数组元素 Schema
   * @param maxItems 最大元素数
   * @return 数组 Schema
   */
  public static Map<String, Object> array(Map<String, Object> items, int maxItems) {
    return Map.of(PROP_TYPE, TYPE_ARRAY, "items", items, "maxItems", maxItems);
  }

  /**
   * 构造带元素数量闭区间约束的数组字段 Schema。
   *
   * @param items 数组元素 Schema
   * @param minItems 最小元素数
   * @param maxItems 最大元素数
   * @return 数组 Schema
   */
  public static Map<String, Object> arrayRange(
      Map<String, Object> items, int minItems, int maxItems) {
    return Map.of(
        PROP_TYPE, TYPE_ARRAY, "items", items, "minItems", minItems, "maxItems", maxItems);
  }
}
