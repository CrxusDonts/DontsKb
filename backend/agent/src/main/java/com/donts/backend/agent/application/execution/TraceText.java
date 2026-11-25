package com.donts.backend.agent.application.execution;

import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import java.util.regex.Pattern;

/** 对展示内容脱敏，避免原始凭据和 SDK 对象进入执行历史。 */
public final class TraceText {
  /** 值不能进入执行历史的字段名。 */
  private static final Pattern SENSITIVE =
      Pattern.compile(
          "(?i).*(?:password|passwd|secret|token|credential|authorization|cookie|api.?key|access.?key|signature).*");

  /** 匹配非结构化工具输出中的授权信息。 */
  private static final Pattern BEARER = Pattern.compile("(?i)Bearer\\s+[^\\s\"',;]+");

  /** 匹配常见供应商密钥前缀，补充按字段名脱敏。 */
  private static final Pattern KEY = Pattern.compile("(?i)(?:sk-|tvly-|e2b_)[a-z0-9_-]{8,}");

  /** 匹配签名和凭据查询参数，展示前将参数值脱敏。 */
  private static final Pattern QUERY =
      Pattern.compile("(?i)([?&][^=\\s]*?(?:token|key|signature|credential)[^=\\s]*=)[^&\\s\"]+");

  /** 匹配诊断文本中键值片段里的凭据。 */
  private static final Pattern ASSIGNMENT =
      Pattern.compile(
          "(?i)((?:\"|')?(?:api[_-]?key|password|secret|access[_-]?token|refresh[_-]?token|authorization|cookie)(?:\"|')?\\s*[:=]\\s*)(?:\"[^\"]*\"|'[^']*'|[^\\s,;}]+)");

  /** URL 即使没有签名参数，也可能包含用户信息。 */
  private static final Pattern USERINFO =
      Pattern.compile("(?i)([a-z][a-z0-9+.-]*://)[^/@\\s]+:[^/@\\s]+@");

  /** 替换执行记录中秘密值的占位文本。 */
  private static final String REDACTED = "[redacted]";

  /** 嵌套对象超过脱敏深度时使用的标记。 */
  private static final String DEPTH_LIMIT_MARKER = "[depth limit]";

  private TraceText() {}

  public static String scrub(String text) {
    String safe = BEARER.matcher(text == null ? "" : text).replaceAll("Bearer " + REDACTED);
    safe = KEY.matcher(safe).replaceAll(REDACTED);
    safe = QUERY.matcher(safe).replaceAll("$1" + REDACTED);
    safe = USERINFO.matcher(safe).replaceAll("$1" + REDACTED + "@");
    return ASSIGNMENT.matcher(safe).replaceAll("$1\"" + REDACTED + "\"").replace("\u0000", "");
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
