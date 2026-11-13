package com.donts.backend.knowledge.application.contentdraft.semantic;

import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.*;

/**
 * 语义协议的严格标量读取；不猜测类型或自动修复用户数据。
 */
public final class SemanticInput {
  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_INVALID_ARGUMENT = "INVALID_ARGUMENT";

  private SemanticInput() {}

  public static Map<String, Object> object(Object input) {
    if (!(input instanceof Map<?, ?> map)) {
      throw error(KEY_INVALID_ARGUMENT, "", "操作必须是对象。");
    }
    Map<String, Object> copy = new LinkedHashMap<>();
    for (var e : map.entrySet()) {
      if (!(e.getKey() instanceof String key)) {
        throw error(KEY_INVALID_ARGUMENT, "", "字段名必须为字符串。");
      }
      copy.put(key, e.getValue());
    }
    return copy;
  }

  public static String text(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof String s) || s.isBlank()) {
      throw error(KEY_INVALID_ARGUMENT, "/" + key, "字段必须是非空字符串。");
    }
    return (String) input.get(key);
  }

  public static String optional(Map<String, Object> input, String key) {
    return input.get(key) == null ? null : text(input, key);
  }

  public static int integer(
      Map<String, Object> input, String key, int fallback, int minimum, int maximum) {
    Object value = input.get(key);
    if (value == null) return fallback;
    if (!(value instanceof Number n)
        || n.doubleValue() != n.intValue()
        || n.intValue() < minimum
        || n.intValue() > maximum) {
      throw error(KEY_INVALID_ARGUMENT, "/" + key, "字段不在允许的整数范围。");
    }
    return ((Number) value).intValue();
  }

  public static boolean flag(Map<String, Object> input, String key, boolean fallback) {
    if (!input.containsKey(key)) return fallback;
    if (!(input.get(key) instanceof Boolean))
      throw error(KEY_INVALID_ARGUMENT, "/" + key, "字段必须是布尔值。");
    return (Boolean) input.get(key);
  }

  public static List<?> list(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof List<?> values) || values.size() > 10000)
      throw error(KEY_INVALID_ARGUMENT, "/" + key, "字段必须是有界数组。");
    return (List<?>) input.get(key);
  }

  public static List<String> ids(Map<String, Object> input, String key) {
    List<String> values = new ArrayList<>();
    for (Object value : list(input, key)) {
      if (!(value instanceof String s) || s.isBlank())
        throw error(KEY_INVALID_ARGUMENT, "/" + key, "块身份必须是非空字符串。");
      values.add((String) value);
    }
    if (values.isEmpty() || new HashSet<>(values).size() != values.size())
      throw error(KEY_INVALID_ARGUMENT, "/" + key, "选择必须非空且没有重复身份。");
    return List.copyOf(values);
  }

  public static void fields(Map<String, Object> input, String... fields) {
    Set<String> allowed = new HashSet<>(List.of(fields));
    allowed.add("type");
    for (String key : input.keySet())
      if (!allowed.contains(key))
        throw error(
            "UNKNOWN_FIELD",
            "/"
                + key.substring(0, Math.min(128, key.length()))
                    .replace("~", "~0")
                    .replace("/", "~1"),
            "操作含未知字段。");
  }

  public static Problem error(String code, String path, String message) {
    return new Problem(new DraftIssue(code, path, message, null, Map.of()));
  }

  public static final class Problem extends RuntimeException {
    /**
     * 受控诊断，不含底层异常。
     */
    private final DraftIssue issue;

    public Problem(DraftIssue issue) {
      this.issue = issue;
    }

    public DraftIssue issue() {
      return issue;
    }
  }
}
