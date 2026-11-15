package com.donts.backend.agent.infrastructure.tavily;

import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchState;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * 供应商动态JSON只在此适配边界读取；经统一JsonUtils转为JDK值，不泄漏Jackson类型。
 */
final class TavilyResponseReader {
  /**
   * 正文的固定协议字段。
   */
  private static final String CONTENT = "content";

  /**
   * 限制与降级说明字段。
   */
  private static final String LIMITATIONS = "limitations";

  /**
   * 供应商响应中的待排队状态值。
   */
  private static final String REMOTE_PENDING = "pending";

  /**
   * 供应商响应中的执行中状态值。
   */
  private static final String REMOTE_IN_PROGRESS = "in_progress";

  /**
   * 供应商响应中的完成状态值。
   */
  private static final String REMOTE_COMPLETED = "completed";

  /**
   * 供应商响应中的失败状态值。
   */
  private static final String REMOTE_FAILED = "failed";

  /**
   * 供应商实际信用点使用字段。
   */
  private static final String CREDITS = "credits";

  private TavilyResponseReader() {}

  static TavilyResponse read(TavilyOperation operation, String body) {
    try {
      Map<?, ?> json = object(JsonUtils.fromJson(body, Object.class));
      if (operation == TavilyOperation.RESEARCH) {
        String id = requestId(json);
        if (!Set.of(REMOTE_PENDING, REMOTE_IN_PROGRESS).contains(text(json, "status", ""))) {
          throw new IllegalArgumentException();
        }
        return new TavilyResponse(id, TavilyResearchState.SUBMITTED.getCode(), null);
      }
      if (operation == TavilyOperation.RESULT) {
        return research(json);
      }
      if (!(json.get("results") instanceof List<?>)) {
        throw new IllegalArgumentException();
      }
      Map<String, Object> evidence =
          evidence(json, operation == TavilyOperation.SEARCH ? CONTENT : "raw_content", 5);
      if (!items(json, "failed_results").isEmpty()) {
        appendLimit(evidence, "部分网页提取失败；未将失败项当作已读取证据。");
      }
      return new TavilyResponse(
          null, TavilyResearchState.COMPLETED.getCode(), JsonUtils.toJson(evidence));
    } catch (RuntimeException error) {
      throw new TavilyCallException("invalid_response", operation == TavilyOperation.RESEARCH);
    }
  }

  private static TavilyResponse research(Map<?, ?> json) {
    String id = requestId(json);
    String status = text(json, "status", "");
    if (Set.of(REMOTE_PENDING, REMOTE_IN_PROGRESS).contains(status)) {
      return new TavilyResponse(id, TavilyResearchState.SUBMITTED.getCode(), null);
    }
    if (status.equals(REMOTE_FAILED)) {
      return new TavilyResponse(id, TavilyResearchState.FAILED.getCode(), null);
    }
    if (!status.equals(REMOTE_COMPLETED) || !(json.get(CONTENT) instanceof String content)) {
      throw new IllegalArgumentException();
    }
    String report = cut(content, 16000);
    if (report.isBlank()) {
      throw new IllegalArgumentException();
    }
    Map<String, Object> value = evidence(json, "", 10);
    value.put("report", report);
    if (!report.equals(content)) {
      appendLimit(value, "研究报告经过16000字节和控制字符限制，仅返回明确标注的节选；不能声称已读取完整报告。");
    }
    return new TavilyResponse(id, TavilyResearchState.COMPLETED.getCode(), JsonUtils.toJson(value));
  }

  private static Map<String, Object> evidence(Map<?, ?> json, String contentKey, int limit) {
    List<Map<String, Object>> results = new ArrayList<>();
    List<String> limitations = new ArrayList<>();
    List<?> array = items(json, contentKey.isEmpty() ? "sources" : "results");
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
      int bytes = url.getBytes(StandardCharsets.UTF_8).length;
      if (total + bytes > 10000) {
        limitations.add("来源URL总长度超过上限。");
        break;
      }
      total += bytes;
      Map<String, Object> source = new LinkedHashMap<>();
      source.put("url", url);
      source.put("title", cut(text(node, "title", url), 200));
      if (!contentKey.isEmpty()) {
        String original = text(node, contentKey, "");
        String content = CONTENT.equals(contentKey) ? cut(original, 3000) : clean(original);
        source.put(CONTENT, content);
        source.put(
            "contentScope", CONTENT.equals(contentKey) ? "search_excerpt" : "extracted_body");
        if (CONTENT.equals(contentKey) && !content.equals(original)) {
          limitations.add("来源正文经过3000字节和控制字符限制，仅返回受控节选。");
        }
        if (!CONTENT.equals(contentKey) && content.isBlank()) {
          limitations.add("来源未返回正文，不能视为已读取网页。");
        }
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

  private static String requestId(Map<?, ?> json) {
    return UUID.fromString(text(json, "request_id", "")).toString();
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
    if (text.getBytes(StandardCharsets.UTF_8).length <= maxBytes) {
      return text;
    }
    StringBuilder result = new StringBuilder();
    int bytes = 0;
    for (int offset = 0; offset < text.length(); ) {
      int cp = text.codePointAt(offset);
      String next = new String(Character.toChars(cp));
      int count = next.getBytes(StandardCharsets.UTF_8).length;
      if (bytes + count > maxBytes) {
        break;
      }
      result.append(next);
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
