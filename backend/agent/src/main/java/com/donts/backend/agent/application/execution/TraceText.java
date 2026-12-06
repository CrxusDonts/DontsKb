package com.donts.backend.agent.application.execution;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.security.SecretRedactor;
import java.util.*;
import java.util.regex.Pattern;

/** 对展示内容脱敏，避免原始凭据和 SDK 对象进入执行历史。 */
public final class TraceText {
  /** 值不能进入执行历史的字段名。 */
  private static final Pattern SENSITIVE =
      Pattern.compile(
          "(?i).*(?:password|passwd|secret|token|credential|authorization|cookie|api.?key|access.?key|signature).*");

  /** 替换执行记录中秘密值的占位文本。 */
  private static final String REDACTED = SecretRedactor.REDACTED;

  /** 嵌套对象超过脱敏深度时使用的标记。 */
  private static final String DEPTH_LIMIT_MARKER = "[depth limit]";

  private TraceText() {}

  public static String scrub(String text) {
    return SecretRedactor.redact(text).replace("\u0000", "");
  }

  public static String json(Object value) {
    return scrub(JsonUtils.toJson(clean(value, 0)));
  }

  public static Object clean(Object value) {
    return clean(value, 0);
  }

  private static Object clean(Object value, int depth) {
    if (depth > 16) {
      return DEPTH_LIMIT_MARKER;
    }
    if (value instanceof Map<?, ?> map) {
      Map<String, Object> result = new LinkedHashMap<>();
      map.forEach(
          (key, child) ->
              result.put(
                  String.valueOf(key),
                  SENSITIVE.matcher(String.valueOf(key)).matches()
                      ? REDACTED
                      : clean(child, depth + 1)));
      return result;
    }
    if (value instanceof Collection<?> items) {
      return items.stream().limit(200).map(item -> clean(item, depth + 1)).toList();
    }
    return value instanceof String text ? scrub(text) : value;
  }

  public static String output(String text) {
    try {
      return json(JsonUtils.fromJson(text, Object.class));
    } catch (RuntimeException ignored) {
      return scrub(text);
    }
  }

  public static String limit(String text, int size) {
    if (size <= 0) {
      return "";
    }
    return text.length() <= size
        ? text
        : text.substring(0, Character.isHighSurrogate(text.charAt(size - 1)) ? size - 1 : size);
  }
}
