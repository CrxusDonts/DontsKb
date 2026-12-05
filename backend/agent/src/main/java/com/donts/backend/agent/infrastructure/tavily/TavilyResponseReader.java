package com.donts.backend.agent.infrastructure.tavily;

import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.common.json.JsonUtils;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 供应商动态 JSON 只在此适配边界读取；经统一 {@link JsonUtils} 转为 JDK 值，不泄漏 Jackson 类型。 */
final class TavilyResponseReader {
  /** 正文的固定协议字段。 */
  private static final String CONTENT = "content";

  /** 限制与降级说明字段。 */
  private static final String LIMITATIONS = "limitations";

  /** 完成态响应编码。 */
  private static final String STATUS_COMPLETED = "completed";

  /** 供应商实际信用点使用字段。 */
  private static final String CREDITS = "credits";

  private TavilyResponseReader() {}

  static TavilyResponse read(TavilyOperation operation, String body) {
    try {
      Map<?, ?> json = object(JsonUtils.fromJson(body, Object.class));
      if (!(json.get("results") instanceof List<?>)) {
        throw new IllegalArgumentException();
      }
      Map<String, Object> evidence =
          evidence(json, operation == TavilyOperation.SEARCH ? CONTENT : "raw_content", 5);
      if (!items(json, "failed_results").isEmpty()) {
        appendLimit(evidence, "部分网页提取失败；未将失败项当作已读取证据。");
      }
      return new TavilyResponse(null, STATUS_COMPLETED, JsonUtils.toJson(evidence));
    } catch (RuntimeException error) {
      throw new TavilyCallException("invalid_response", false);
    }
  }

  private static Map<String, Object> evidence(Map<?, ?> json, String contentKey, int limit) {
    List<Map<String, Object>> results = new ArrayList<>();
    List<String> limitations = new ArrayList<>();
    List<?> array = items(json, "results");
    int total = 0;
    for (Object value : array) {
      if (results.size() >= limit) {
        limitations.add("来源数量已按本地上限截断。");
        break;
      }
      Map<?, ?> node = object(value);
      String url;
      try {
        url = TavilyRequest.publicUrl(text(node, "url", ""));
      } catch (IllegalArgumentException error) {
        limitations.add("已省略无效或非公开来源URL。");
        continue;
      }
      int bytes = Utf8.encodedLength(url);
      if (total + bytes > 10000) {
        limitations.add("来源URL总长度超过上限。");
        break;
      }
      total += bytes;
      Map<String, Object> source = new LinkedHashMap<>();
      source.put("url", url);
      source.put("title", cut(text(node, "title", url), 200));
      String original = text(node, contentKey, "");
      String content = CONTENT.equals(contentKey) ? cut(original, 3000) : clean(original);
      source.put(CONTENT, content);
      source.put("contentScope", CONTENT.equals(contentKey) ? "search_excerpt" : "extracted_body");
      if (CONTENT.equals(contentKey) && !content.equals(original)) {
        limitations.add("来源正文经过3000字节和控制字符限制，仅返回受控节选。");
      }
      if (!CONTENT.equals(contentKey) && content.isBlank()) {
        limitations.add("来源未返回正文，不能视为已读取网页。");
      }
      results.add(source);
    }
    if (results.isEmpty()) {
      limitations.add("未返回可核实的公开来源，不能据此声称已完成网页核实。");
    }
    Map<String, Object> evidence = new LinkedHashMap<>();
    evidence.put("sources", results);
    evidence.put(LIMITATIONS, limitations);
    Object usage = json.get("usage");
    if (usage instanceof Map<?, ?> counters
        && counters.get(CREDITS) instanceof Number number
        && Double.isFinite(number.doubleValue())) {
      evidence.put(CREDITS, number.doubleValue());
    }
    return evidence;
  }

  private static Map<?, ?> object(Object value) {
    if (!(value instanceof Map<?, ?> result)) {
      throw new IllegalArgumentException();
    }
    return result;
  }

  private static List<?> items(Map<?, ?> json, String key) {
    Object value = json.get(key);
    if (value == null) {
      return List.of();
    }
    if (!(value instanceof List<?> result)) {
      throw new IllegalArgumentException();
    }
    return result;
  }

  private static String text(Map<?, ?> json, String key, String fallback) {
    return json.get(key) instanceof String result ? result : fallback;
  }

  private static void appendLimit(Map<String, Object> evidence, String message) {
    List<String> limits = new ArrayList<>();
    if (evidence.get(LIMITATIONS) instanceof List<?> old) {
      old.forEach(value -> limits.add(String.valueOf(value)));
    }
    limits.add(message);
    evidence.put(LIMITATIONS, limits);
  }

  private static String cut(String original, int maxBytes) {
    String text = clean(original);
    if (Utf8.encodedLength(text) <= maxBytes) {
      return text;
    }
    StringBuilder result = new StringBuilder();
    int bytes = 0;
    for (int offset = 0; offset < text.length(); ) {
      int cp = text.codePointAt(offset);
      int count = Utf8.encodedLength(new String(Character.toChars(cp)));
      if (bytes + count > maxBytes) {
        break;
      }
      result.appendCodePoint(cp);
      bytes += count;
      offset += Character.charCount(cp);
    }
    return result.toString();
  }

  private static String clean(String original) {
    StringBuilder clean = new StringBuilder();
    original
        .codePoints()
        .filter(cp -> cp == '\n' || cp == '\t' || !Character.isISOControl(cp))
        .forEach(clean::appendCodePoint);
    return clean.toString();
  }
}
