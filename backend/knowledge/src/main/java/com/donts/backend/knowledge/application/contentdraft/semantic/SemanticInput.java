package com.donts.backend.knowledge.application.contentdraft.semantic;

import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.draft.DraftIssueCode;
import java.util.*;

/**
 * 语义协议的严格标量读取；不猜测类型或自动修复用户数据。
 */
public final class SemanticInput {
  private SemanticInput() {}

  public static Map<String, Object> object(Object input) {
    if (!(input instanceof Map<?, ?> map)) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, "", "操作必须是对象。");
    }
    Map<String, Object> copy = new LinkedHashMap<>();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      if (!(entry.getKey() instanceof String key)) {
        throw error(DraftIssueCode.INVALID_ARGUMENT, "", "字段名必须为字符串。");
      }
      copy.put(key, entry.getValue());
    }
    return copy;
  }

  public static String text(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof String s) || s.isBlank()) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, "/" + key, "字段必须是非空字符串。");
    }
    return s;
  }

  public static String optional(Map<String, Object> input, String key) {
    return input.get(key) == null ? null : text(input, key);
  }

  public static int integer(
      Map<String, Object> input, String key, int fallback, int minimum, int maximum) {
    Object value = input.get(key);
    if (value == null) {
      return fallback;
    }
    if (!(value instanceof Number n)
        || n.doubleValue() != n.intValue()
        || n.intValue() < minimum
        || n.intValue() > maximum) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, "/" + key, "字段不在允许的整数范围。");
    }
    return n.intValue();
  }

  public static boolean flag(Map<String, Object> input, String key, boolean fallback) {
    if (!input.containsKey(key)) {
      return fallback;
    }
    if (!(input.get(key) instanceof Boolean)) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, "/" + key, "字段必须是布尔值。");
    }
    return (Boolean) input.get(key);
  }

  public static List<?> list(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof List<?> values) || values.size() > 10000) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, "/" + key, "字段必须是有界数组。");
    }
    return values;
  }

  public static List<String> ids(Map<String, Object> input, String key) {
    List<String> values = new ArrayList<>();
    for (Object value : list(input, key)) {
      if (!(value instanceof String s) || s.isBlank()) {
        throw error(DraftIssueCode.INVALID_ARGUMENT, "/" + key, "块身份必须是非空字符串。");
      }
      values.add(s);
    }
    if (values.isEmpty() || new HashSet<>(values).size() != values.size()) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, "/" + key, "选择必须非空且没有重复身份。");
    }
    return List.copyOf(values);
  }

  public static void fields(Map<String, Object> input, String... fields) {
    Set<String> allowed = new HashSet<>(List.of(fields));
    allowed.add(TiptapWireKeys.TYPE);
    for (String key : input.keySet()) {
      if (!allowed.contains(key)) {
        throw error(
            DraftIssueCode.UNKNOWN_FIELD,
            "/"
                + key.substring(0, Math.min(128, key.length()))
                    .replace("~", "~0")
                    .replace("/", "~1"),
            "操作含未知字段。");
      }
    }
  }

  /**
   * 按标准草稿诊断枚举构造受控输入错误。
   *
   * @param code 诊断错误码
   * @param path 问题定位路径
   * @param message 中文错误说明
   * @return 带结构化诊断的受控异常
   */
  public static Problem error(DraftIssueCode code, String path, String message) {
    return new Problem(DraftIssue.of(code, path, message));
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
