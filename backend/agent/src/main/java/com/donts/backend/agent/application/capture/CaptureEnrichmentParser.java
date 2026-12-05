package com.donts.backend.agent.application.capture;

import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentOutcome;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentResult;
import com.donts.backend.capture.api.CaptureAiEnricher.SummaryBasis;
import com.donts.backend.common.json.JsonUtils;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * 收集卡片后台 AI 理解的纯 Java 提示词组装与结构化输出解析校验器。
 *
 * <p>不依赖 Spring 或模型 SDK，负责上下文有效性判定、有界提示词构建、JSON/代码块/平衡花括号提取以及摘要、图片说明（含 OCR）与标签的规范化校验。
 */
public final class CaptureEnrichmentParser {
  /**
   * 传给模型的原始文本最大字符数预算。
   */
  private static final int MAX_RAW_TEXT_CHARS = 12_000;

  /**
   * 传给模型的网页主文 Markdown 最大字符数预算。
   */
  private static final int MAX_MARKDOWN_CHARS = 16_000;

  /**
   * 传给模型的追记合计最大字符数预算。
   */
  private static final int MAX_ENTRIES_CHARS = 6_000;

  /**
   * 传给模型参考的高频已有标签词表上限。
   */
  private static final int MAX_EXISTING_TAGS = 50;

  /**
   * 单张卡片最多返回的推荐标签数量。
   */
  private static final int MAX_OUTPUT_TAGS = 5;

  /**
   * 单个推荐标签允许的最大字符长度。
   */
  private static final int MAX_TAG_LENGTH = 50;

  /**
   * 输出摘要与图片说明的最大 Unicode 码点数。
   */
  private static final int MAX_TEXT_OUTPUT_CODE_POINTS = 2000;

  /**
   * Markdown 代码块围栏分隔符。
   */
  private static final String CODE_FENCE = "```";

  /**
   * 模型返回字符形式的空值字面量，需规整为 null。
   */
  private static final String NULL_LITERAL = "null";

  /**
   * 输出 JSON 中的摘要字段名。
   */
  private static final String FIELD_SUMMARY = "summary";

  /**
   * 输出 JSON 中的图片说明字段名。
   */
  private static final String FIELD_IMAGE_CAPTION = "imageCaption";

  /**
   * 输出 JSON 中的标签数组字段名。
   */
  private static final String FIELD_TAGS = "tags";

  /**
   * 模型未返回有效理解内容时的受控错误码。
   */
  private static final String ERROR_EMPTY_MODEL_OUTPUT = "empty_model_output";

  /**
   * 模型输出无法解析为合法结构化 JSON 时的受控错误码。
   */
  private static final String ERROR_INVALID_MODEL_OUTPUT = "invalid_model_output";

  /**
   * 文本超过预算裁剪后追加的统一截断标记。
   */
  private static final String TRUNCATION_SUFFIX = "\n...(内容已截断)";

  /** 投影本次模型可读的卡片字段。标题、正文、站点元数据和追记各占独立 JSON 值。 */
  public String buildUserPrompt(EnrichmentRequest request, boolean includeImages) {
    Map<String, Object> card = new LinkedHashMap<>();
    putText(card, "kind", request.kind());
    putText(card, "title", request.title());
    putText(card, "sourceUrl", request.sourceUrl());
    putText(card, "snapshotTitle", request.snapshotTitle());
    putText(card, "snapshotSiteName", request.snapshotSiteName());
    putText(card, "snapshotDescription", request.snapshotDescription());
    if (StringUtils.isNotBlank(request.rawText())) {
      card.put("rawText", truncateChars(request.rawText().strip(), MAX_RAW_TEXT_CHARS));
    }
    if (StringUtils.isNotBlank(request.snapshotMarkdown())) {
      card.put(
          "snapshotMarkdown",
          truncateChars(request.snapshotMarkdown().strip(), MAX_MARKDOWN_CHARS));
    }
    List<String> entries = boundedEntries(request.entries());
    if (!entries.isEmpty()) {
      card.put("entries", entries);
    }
    List<String> tags =
        request.existingTagNames().stream()
            .filter(StringUtils::isNotBlank)
            .map(String::strip)
            .limit(MAX_EXISTING_TAGS)
            .toList();
    if (!tags.isEmpty()) {
      card.put("existingTagNames", tags);
    }
    if (!request.images().isEmpty()) {
      card.put("attachedImages", includeImages ? request.images().size() : 0);
    }
    return JsonUtils.toJson(card);
  }

  /**
   * 解析并校验模型原始输出文本，产出受控的 {@link EnrichmentResult}。
   *
   * @param rawOutput 模型返回的原始文本（允许包含 Markdown 代码块或前后解释文字）
   * @param includeImages 本次调用是否实际发送了图片样本；为 false 时强制置空 imageCaption
   * @param modelName 实际调用的模型名称
   * @param basis 由实际发送的可信材料确定的摘要依据
   * @return 解析校验后的理解结果（ready 或带固定受控错误码的 failed）
   */
  public EnrichmentResult parseAndValidate(
      String rawOutput, boolean includeImages, String modelName, SummaryBasis basis) {
    // 1. 过滤空白响应，按“整段直解 -> 代码块提取 -> 平衡花括号扫描”顺序提取 JSON 对象。
    if (StringUtils.isBlank(rawOutput)) {
      return EnrichmentResult.failed(ERROR_EMPTY_MODEL_OUTPUT);
    }
    Map<?, ?> payload = parseJsonObject(rawOutput);
    if (payload == null) {
      return EnrichmentResult.failed(ERROR_INVALID_MODEL_OUTPUT);
    }

    // 2. 严格校验 summary/imageCaption/tags 字段类型契约，拒绝结构异常的输出。
    Object rawSummary = payload.get(FIELD_SUMMARY);
    Object rawCaption = payload.get(FIELD_IMAGE_CAPTION);
    Object rawTags = payload.get(FIELD_TAGS);
    if (!isValidStringOrNull(rawSummary)
        || !isValidStringOrNull(rawCaption)
        || (rawTags != null && !(rawTags instanceof List<?>))) {
      return EnrichmentResult.failed(ERROR_INVALID_MODEL_OUTPUT);
    }

    // 3. 规整摘要、图片说明与标签：清洗非法字符与 "null" 字面量，未发图片时禁止写入 imageCaption。
    String summary = normalizeText((String) rawSummary);
    String imageCaption = includeImages ? normalizeText((String) rawCaption) : null;
    List<String> tags = normalizeTags((List<?>) rawTags);

    // 4. 若规整后无任何实质输出，归类为空输出失败而非静默写入空结果。
    if (summary == null && imageCaption == null && tags.isEmpty()) {
      return EnrichmentResult.failed(ERROR_EMPTY_MODEL_OUTPUT);
    }
    return EnrichmentResult.builder()
        .outcome(EnrichmentOutcome.READY)
        .summary(summary)
        .imageCaption(imageCaption)
        .tags(tags)
        .modelName(modelName)
        .basis(basis)
        .build();
  }

  /**
   * 在不切分 UTF-16 代理对的前提下按最大字符数截断文本，并附加统一截断提示。
   *
   * @param text 待裁剪文本
   * @param maxChars 允许保留的最大字符长度
   * @return 未超限时返回原文，超限时返回安全截断后的文本
   */
  public static String truncateChars(String text, int maxChars) {
    if (text == null) {
      return "";
    }
    int bound = Math.max(0, maxChars);
    if (text.length() <= bound) {
      return text;
    }
    int cut = bound;
    if (cut > 0 && Character.isHighSurrogate(text.charAt(cut - 1))) {
      cut--;
    }
    return text.substring(0, cut).stripTrailing() + TRUNCATION_SUFFIX;
  }

  private static List<String> boundedEntries(List<String> entries) {
    List<String> result = new ArrayList<>();
    int remaining = MAX_ENTRIES_CHARS;
    for (String entry : entries) {
      if (StringUtils.isBlank(entry)) {
        continue;
      }
      String text = entry.strip();
      result.add(truncateChars(text, remaining));
      remaining -= text.length() + 1;
      if (remaining <= 0) {
        break;
      }
    }
    return result;
  }

  private static boolean isValidStringOrNull(Object value) {
    return value == null || value instanceof String;
  }

  private static Map<?, ?> parseJsonObject(String rawOutput) {
    String trimmed = rawOutput.strip();
    String candidate = extractFencedBlock(trimmed);
    Map<?, ?> direct = tryParseMap(candidate);
    if (direct != null) {
      return direct;
    }
    return scanEmbeddedJsonObject(candidate);
  }

  private static String extractFencedBlock(String text) {
    int firstFence = text.indexOf(CODE_FENCE);
    if (firstFence < 0) {
      return text;
    }
    int lineBreak = text.indexOf('\n', firstFence + CODE_FENCE.length());
    if (lineBreak < 0) {
      return text;
    }
    int closingFence = text.lastIndexOf(CODE_FENCE);
    if (closingFence <= lineBreak) {
      return text;
    }
    String inner = text.substring(lineBreak + 1, closingFence).strip();
    return inner.isEmpty() ? text : inner;
  }

  private static Map<?, ?> scanEmbeddedJsonObject(String text) {
    for (int i = 0; i < text.length(); i++) {
      if (text.charAt(i) != '{') {
        continue;
      }
      int end = findBalancedObjectEnd(text, i);
      if (end > i) {
        Map<?, ?> parsed = tryParseMap(text.substring(i, end + 1));
        if (parsed != null) {
          return parsed;
        }
      }
    }
    return null;
  }

  private static int findBalancedObjectEnd(String text, int start) {
    int depth = 0;
    boolean inString = false;
    boolean escaped = false;
    for (int i = start; i < text.length(); i++) {
      char ch = text.charAt(i);
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch == '\\') {
          escaped = true;
        } else if (ch == '"') {
          inString = false;
        }
        continue;
      }
      if (ch == '"') {
        inString = true;
      } else if (ch == '{') {
        depth++;
      } else if (ch == '}') {
        depth--;
        if (depth == 0) {
          return i;
        }
      }
    }
    return -1;
  }

  private static Map<?, ?> tryParseMap(String json) {
    if (StringUtils.isBlank(json) || !json.startsWith("{") || !json.endsWith("}")) {
      return null;
    }
    try {
      Object decoded = JsonUtils.fromJson(json, Object.class);
      return decoded instanceof Map<?, ?> map ? map : null;
    } catch (RuntimeException ignored) {
      return null;
    }
  }

  private static String normalizeText(String raw) {
    if (StringUtils.isBlank(raw)) {
      return null;
    }
    String stripped = stripUnsafeCodePoints(raw).strip();
    if (stripped.isEmpty() || NULL_LITERAL.equalsIgnoreCase(stripped)) {
      return null;
    }
    return truncateCodePoints(stripped, MAX_TEXT_OUTPUT_CODE_POINTS);
  }

  private static List<String> normalizeTags(List<?> rawTags) {
    if (CollectionUtils.isEmpty(rawTags)) {
      return List.of();
    }
    Map<String, String> deduped = new LinkedHashMap<>();
    for (Object item : rawTags) {
      if (!(item instanceof String raw)) {
        continue;
      }
      String candidate = stripUnsafeCodePoints(raw).strip();
      while (candidate.startsWith("#")) {
        candidate = candidate.substring(1).strip();
      }
      candidate = candidate.replaceAll("\\s+", "-");
      if (candidate.isEmpty()
          || NULL_LITERAL.equalsIgnoreCase(candidate)
          || candidate.length() > MAX_TAG_LENGTH) {
        continue;
      }
      deduped.putIfAbsent(candidate.toLowerCase(Locale.ROOT), candidate);
      if (deduped.size() >= MAX_OUTPUT_TAGS) {
        break;
      }
    }
    return List.copyOf(deduped.values());
  }

  private static String stripUnsafeCodePoints(String raw) {
    StringBuilder clean = new StringBuilder();
    raw.codePoints()
        .forEach(
            cp -> {
              if (cp == 0 || (cp >= Character.MIN_SURROGATE && cp <= Character.MAX_SURROGATE)) {
                return;
              }
              clean.appendCodePoint(cp);
            });
    return clean.toString();
  }

  private static void putText(Map<String, Object> card, String key, String value) {
    if (StringUtils.isNotBlank(value)) {
      card.put(key, value.strip());
    }
  }

  private static String truncateCodePoints(String text, int maxCodePoints) {
    if (text.codePointCount(0, text.length()) <= maxCodePoints) {
      return text;
    }
    int endIndex = text.offsetByCodePoints(0, maxCodePoints);
    return text.substring(0, endIndex);
  }
}
