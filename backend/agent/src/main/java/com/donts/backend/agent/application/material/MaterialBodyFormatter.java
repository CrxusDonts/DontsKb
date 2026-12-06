package com.donts.backend.agent.application.material;

import com.donts.backend.capture.api.CaptureAgentApi.Snapshot;
import com.google.common.base.Utf8;
import java.nio.CharBuffer;
import java.util.ArrayList;
import java.util.List;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * 知识文档与收集卡片冻结正文的段落拼装与 UTF-8 码点安全预算裁剪器，严格保持 64 KiB 普通材料上限。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class MaterialBodyFormatter {
  /** 单份普通知识/收集材料允许的最大 UTF-8 字节预算，与研究策略及数据库约束一致。 */
  static final int MAX_MATERIAL_BYTES = 65_536;

  /** 正文超出 64 KiB 预算时附加的截断提示后缀。 */
  private static final String TRUNCATED_SUFFIX = "\n\n...(内容已截断)";

  /** 网页正文快照在收集材料中的章节标题前缀。 */
  private static final String SNAPSHOT_SECTION_HEADER = "## 网页正文快照\n";

  /**
   * 组装收集卡片的富上下文正文（来源链接、标签、AI 摘要、图说、原文、追记与网页正文快照），并裁剪至 64 KiB 内。
   *
   * @param capture 收集卡片快照
   * @param text 卡片原始正文文本
   * @return 符合字节预算的冻结正文
   */
  static String buildCaptureBody(Snapshot capture, String text) {
    String sourceUrl = StringUtils.stripToNull(capture.sourceUrl());
    List<String> tags = nonBlankItems(capture.tags());
    String summary = StringUtils.stripToNull(capture.summary());
    String imageCaption = StringUtils.stripToNull(capture.imageCaption());
    String readableMarkdown = StringUtils.stripToNull(capture.readableMarkdown());
    List<String> entries = nonBlankItems(capture.entries());

    if (!hasEnrichedCaptureFields(
        sourceUrl, tags, summary, imageCaption, readableMarkdown, entries)) {
      String simple = text == null ? "" : text;
      return truncateUtf8Bytes(simple, MAX_MATERIAL_BYTES, TRUNCATED_SUFFIX);
    }

    List<String> sections =
        buildCaptureSections(sourceUrl, tags, summary, imageCaption, text, entries);
    String prefix =
        truncateUtf8Bytes(String.join("\n\n", sections), MAX_MATERIAL_BYTES, TRUNCATED_SUFFIX);
    if (readableMarkdown == null) {
      return prefix;
    }
    String separator = prefix.isEmpty() ? "" : "\n\n";
    String header = separator + SNAPSHOT_SECTION_HEADER;
    int prefixBytes = Utf8.encodedLength(prefix);
    int headerBytes = Utf8.encodedLength(header);
    int remainingBytes = MAX_MATERIAL_BYTES - prefixBytes - headerBytes;
    if (remainingBytes <= 64) {
      return prefix;
    }
    String boundedSnapshot = truncateUtf8Bytes(readableMarkdown, remainingBytes, TRUNCATED_SUFFIX);
    return prefix + header + boundedSnapshot;
  }

  /**
   * 将按短句柄懒冻结的知识文档或收集卡片正文规范为非空且不超过 64 KiB UTF-8 预算的安全正文。
   *
   * @param raw 原始渲染正文
   * @param fallbackTitle 正文为空时的标题回退文本
   * @return 非空且满足单份材料字节预算的正文
   */
  static String boundCitationBody(String raw, String fallbackTitle) {
    String base = StringUtils.isBlank(raw) ? StringUtils.defaultIfBlank(fallbackTitle, "-") : raw;
    String bounded = truncateUtf8Bytes(base, MAX_MATERIAL_BYTES, TRUNCATED_SUFFIX);
    return bounded.isEmpty() ? "-" : bounded;
  }

  private static boolean hasEnrichedCaptureFields(
      String sourceUrl,
      List<String> tags,
      String summary,
      String imageCaption,
      String readableMarkdown,
      List<String> entries) {
    return sourceUrl != null
        || !tags.isEmpty()
        || summary != null
        || imageCaption != null
        || readableMarkdown != null
        || !entries.isEmpty();
  }

  private static List<String> buildCaptureSections(
      String sourceUrl,
      List<String> tags,
      String summary,
      String imageCaption,
      String text,
      List<String> entries) {
    List<String> sections = new ArrayList<>();
    List<String> metaLines = new ArrayList<>();
    if (sourceUrl != null) {
      metaLines.add("来源链接：" + sourceUrl);
    }
    if (!tags.isEmpty()) {
      metaLines.add("标签：" + String.join("、", tags));
    }
    if (!metaLines.isEmpty()) {
      sections.add(String.join("\n", metaLines));
    }
    if (summary != null) {
      sections.add("## AI 摘要\n" + summary);
    }
    if (imageCaption != null) {
      sections.add("## 图片说明与文字识别\n" + imageCaption);
    }
    String rawText = StringUtils.stripToNull(text);
    if (rawText != null) {
      sections.add("## 原始内容\n" + rawText);
    }
    if (!entries.isEmpty()) {
      List<String> lines = entries.stream().map(entry -> "- " + entry).toList();
      sections.add("## 追记\n" + String.join("\n", lines));
    }
    return sections;
  }

  private static List<String> nonBlankItems(List<String> items) {
    if (CollectionUtils.isEmpty(items)) {
      return List.of();
    }
    List<String> cleaned = new ArrayList<>();
    for (String item : items) {
      String stripped = StringUtils.stripToNull(item);
      if (stripped != null) {
        cleaned.add(stripped);
      }
    }
    return List.copyOf(cleaned);
  }

  private static String truncateUtf8Bytes(String value, int maxBytes, String suffix) {
    if (value == null || maxBytes <= 0) {
      return "";
    }
    if (Utf8.encodedLength(value) <= maxBytes) {
      return value;
    }
    int targetBytes = maxBytes - Utf8.encodedLength(suffix);
    if (targetBytes <= 0) {
      return sliceUtf8ByCodePoints(value, maxBytes);
    }
    return sliceUtf8ByCodePoints(value, targetBytes) + suffix;
  }

  private static String sliceUtf8ByCodePoints(String value, int maxBytes) {
    StringBuilder out = new StringBuilder();
    int used = 0;
    for (int offset = 0; offset < value.length(); ) {
      int cp = value.codePointAt(offset);
      int charCount = Character.charCount(cp);
      int cpBytes = Utf8.encodedLength(CharBuffer.wrap(value, offset, offset + charCount));
      if (used + cpBytes > maxBytes) {
        break;
      }
      out.appendCodePoint(cp);
      used += cpBytes;
      offset += charCount;
    }
    return out.toString().stripTrailing();
  }
}
