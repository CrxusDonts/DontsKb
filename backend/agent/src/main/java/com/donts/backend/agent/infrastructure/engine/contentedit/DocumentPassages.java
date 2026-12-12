package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;

/** 直接在已校验的顶层块上定位章节和片段，避免渲染整篇再解析 Markdown。 */
final class DocumentPassages {
  /** 单条命中最多提供前后各 100 个码点的上下文。 */
  private static final int CONTEXT = 100;

  /** 为分页与文档元数据保留空间。 */
  private static final int PAGE_BYTES = BoundedToolOutput.MAX_READ_BYTES - 2048;

  /** 片段字段名。 */
  private static final String EXCERPT = "excerpt";

  /** 表示省略了匹配窗口外的正文。 */
  private static final String ELLIPSIS = "…";

  private DocumentPassages() {}

  /** 同级或更高标题结束当前章节，低级标题与正文一起保留。 */
  static DocumentContent section(DocumentContent content, String section) {
    List<EditorNode> blocks = content.editor().children();
    int index = 0;
    int start = -1;
    int level = 0;
    int end = blocks.size();
    for (int i = 0; i < blocks.size(); i++) {
      if (blocks.get(i) instanceof HeadingNode heading) {
        if (start >= 0 && heading.level() <= level) {
          end = i;
          break;
        }
        if (section.equals("s" + (++index))) {
          start = i;
          level = heading.level();
        }
      }
    }
    if (start < 0) {
      return null;
    }
    DocNode slice = new DocNode(blocks.subList(start, end));
    return new DocumentContent(content.schemaVersion(), slice);
  }

  /** 短文直接读正文。有标题的长文先提供每节开头，按需再渲染指定章节。 */
  static boolean needsOverview(EditorNode root) {
    if (root.children().stream().noneMatch(HeadingNode.class::isInstance)) {
      return false;
    }
    int bytes = 0;
    for (EditorNode block : root.children()) {
      StringBuilder text = new StringBuilder();
      block.appendPlainText(text);
      bytes += Utf8.encodedLength(text);
      if (bytes > BoundedToolOutput.HEAD_BYTES) {
        return true;
      }
    }
    return false;
  }

  private static String lead(List<EditorNode> blocks, int start) {
    StringBuilder text = new StringBuilder();
    for (int i = start; i < blocks.size() && text.length() <= 200; i++) {
      EditorNode next = blocks.get(i);
      if (next instanceof HeadingNode) {
        break;
      }
      next.appendPlainText(text);
      text.append(' ');
    }
    return prefix(StringUtils.normalizeSpace(text.toString()), 180);
  }

  private static String prefix(String text, int length) {
    if (text.codePointCount(0, text.length()) <= length) {
      return text;
    }
    return text.substring(0, text.offsetByCodePoints(0, length)) + ELLIPSIS;
  }

  private static String window(String text, Matcher match) {
    int start =
        text.offsetByCodePoints(
            match.start(), -Math.min(CONTEXT, text.codePointCount(0, match.start())));
    int end =
        text.offsetByCodePoints(
            match.end(), Math.min(CONTEXT, text.codePointCount(match.end(), text.length())));
    return (start > 0 ? ELLIPSIS : "")
        + text.substring(start, end)
        + (end < text.length() ? ELLIPSIS : "");
  }

  /** 目录只列标题，概览附章节开头，关键词查询按字面量返回命中的块片段。 */
  static boolean page(
      EditorNode root,
      String query,
      int offset,
      int limit,
      boolean overview,
      Map<String, Object> payload) {
    Pattern pattern =
        query == null
            ? null
            : Pattern.compile(
                query, Pattern.LITERAL | Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    List<Map<String, Object>> items = new ArrayList<>();
    int section = 0;
    int seen = 0;
    int bytes = 0;
    boolean more = false;
    List<EditorNode> blocks = root.children();
    for (int i = 0; i < blocks.size(); i++) {
      EditorNode block = blocks.get(i);
      if (block instanceof HeadingNode) {
        section++;
      } else if (pattern == null) {
        continue;
      }
      StringBuilder buffer = new StringBuilder();
      block.appendPlainText(buffer);
      String text = buffer.toString().strip();
      Matcher match = pattern == null ? null : pattern.matcher(text);
      if (match != null && !match.find()) {
        continue;
      }
      if (seen++ < offset) {
        continue;
      }
      Map<String, Object> item = new LinkedHashMap<>();
      if (section > 0) {
        item.put("section", "s" + section);
      }
      if (block instanceof HeadingNode heading) {
        item.put("level", heading.level());
      }
      if (match == null) {
        item.put("title", prefix(text, 120));
        if (overview) {
          String excerpt = lead(blocks, i + 1);
          if (!excerpt.isBlank()) {
            item.put(EXCERPT, excerpt);
          }
        }
      } else {
        item.put(EXCERPT, window(text, match));
      }
      bytes += Utf8.encodedLength(JsonUtils.toJson(item)) + 1;
      if (items.size() >= limit || bytes > (overview ? BoundedToolOutput.HEAD_BYTES : PAGE_BYTES)) {
        more = true;
        break;
      }
      items.add(item);
    }
    payload.put(pattern == null ? "sections" : "matches", items);
    payload.put("truncated", more);
    if (more) {
      payload.put("nextOffset", offset + items.size());
    }
    return items.stream().anyMatch(item -> item.containsKey(EXCERPT));
  }
}
