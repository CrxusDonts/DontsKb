package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.dto.CandidateContentSummary;
import com.donts.backend.agent.application.content.dto.CandidatePayload;
import com.donts.backend.agent.application.content.dto.CandidateVerification;
import com.donts.backend.agent.application.content.dto.VerifiedCandidateBlock;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

/** 只读取已持久化的准备结果，不重新读取当前文档或重新编译模型输入。 */
public final class CandidateVerifications {
  /** 完整前后原生正文的合计内联上限。 */
  private static final int MAX_INLINE_BYTES = 16000;

  /** 单次摘要包含的变化块数，权威总数仍单独返回。 */
  private static final int MAX_CHANGED_BLOCKS = 20;

  /** 每侧摘录最多包含的Unicode码点数。 */
  private static final int EXCERPT_CODE_POINTS = 160;

  /** 首个文字变化前保留的上下文码点数。 */
  private static final int LEADING_CONTEXT_CODE_POINTS = 40;

  private CandidateVerifications() {}

  /**
   * 从不可变准备结果提取实际变化，正文省略时保留定位摘录。
   * @param payload 已冻结的候选与原文；无有效正文时可为空
   * @return 有界核对证据及明确遗漏范围
   */
  public static CandidateVerification describe(CandidatePayload payload) {
    if (payload == null || payload.content() == null) {
      return CandidateVerification.builder()
          .nodeCounts(Map.of())
          .changedBlocks(List.of())
          .changedBlockCount(0)
          .complete(false)
          .omitted(List.of("candidate_content"))
          .build();
    }
    DocumentContent after = payload.content();
    DocumentContent before =
        payload.edit() == null ? null : payload.edit().prepared().before().content();
    Map<String, EditorNode> beforeBlocks = blocks(before);
    Map<String, EditorNode> afterBlocks = blocks(after);
    boolean originKnown = payload.create() != null || payload.edit() != null;
    List<String> ids = changedIds(payload, afterBlocks);
    int total =
        payload.edit() == null
            ? ids.size()
            : payload.edit().prepared().preview().changedBlockCount();
    List<String> omitted = new ArrayList<>();
    if (!originKnown) {
      omitted.add("candidate_origin");
    }
    boolean truncated =
        ids.size() > MAX_CHANGED_BLOCKS
            || (payload.edit() != null && payload.edit().prepared().preview().truncated());
    if (truncated) {
      omitted.add("changed_blocks");
    }
    int beforeBytes = encodedBytes(before);
    int afterBytes = encodedBytes(after);
    boolean inline = beforeBytes + afterBytes <= MAX_INLINE_BYTES;
    if (!inline) {
      if (before != null) {
        omitted.add("before_content");
      }
      omitted.add("after_content");
    }
    List<VerifiedCandidateBlock> changes =
        ids.stream()
            .limit(MAX_CHANGED_BLOCKS)
            .map(id -> describeBlock(id, beforeBlocks.get(id), afterBlocks.get(id)))
            .toList();
    CandidateContentSummary beforeSummary =
        payload.edit() == null
            ? null
            : new CandidateContentSummary(
                payload.edit().prepared().before().title(),
                payload.edit().prepared().before().revision(),
                beforeBytes);
    String afterTitle =
        payload.create() != null
            ? payload.create().title()
            : payload.edit() == null ? null : payload.edit().prepared().candidate().title();
    CandidateContentSummary afterSummary =
        new CandidateContentSummary(afterTitle, null, afterBytes);
    return CandidateVerification.builder()
        .nodeCounts(nodeCounts(after))
        .changedBlocks(changes)
        .changedBlockCount(total)
        .before(inline ? before : null)
        .after(inline ? after : null)
        .beforeSummary(beforeSummary)
        .afterSummary(afterSummary)
        .complete(originKnown && inline && !truncated)
        .omitted(omitted)
        .build();
  }

  private static List<String> changedIds(CandidatePayload payload, Map<String, EditorNode> after) {
    return payload.edit() == null
        ? payload.create() == null ? List.of() : List.copyOf(after.keySet())
        : payload.edit().prepared().preview().changedBlockIds();
  }

  private static VerifiedCandidateBlock describeBlock(
      String id, EditorNode before, EditorNode after) {
    String oldText = plainText(before);
    String newText = plainText(after);
    // 按码点定位改动，保证摘录边界保留完整emoji。
    int difference =
        Arrays.mismatch(oldText.codePoints().toArray(), newText.codePoints().toArray());
    int start = Math.max(0, Math.max(0, difference) - LEADING_CONTEXT_CODE_POINTS);
    String beforeText = before == null ? null : excerpt(oldText, start);
    String afterText = after == null ? null : excerpt(newText, start);
    EditorNode node = after == null ? before : after;
    String change =
        before == null
            ? "added"
            : after == null ? "removed" : Objects.equals(before, after) ? "moved" : "modified";
    return VerifiedCandidateBlock.builder()
        .blockId(id)
        .type(node == null ? null : node.type().getCode())
        .change(change)
        .beforeText(beforeText)
        .afterText(afterText)
        .textTruncated(
            (before != null && !oldText.equals(beforeText))
                || (after != null && !newText.equals(afterText)))
        .build();
  }

  private static String excerpt(String text, int start) {
    int length = text.codePointCount(0, text.length());
    int first = Math.min(start, length);
    int last = Math.min(length, first + EXCERPT_CODE_POINTS);
    return text.substring(text.offsetByCodePoints(0, first), text.offsetByCodePoints(0, last));
  }

  private static String plainText(EditorNode node) {
    if (node == null) {
      return "";
    }
    StringBuilder result = new StringBuilder();
    node.appendPlainText(result);
    return result.toString();
  }

  private static int encodedBytes(DocumentContent content) {
    return content == null ? 0 : JsonUtils.toJson(content).getBytes(StandardCharsets.UTF_8).length;
  }

  private static Map<String, EditorNode> blocks(DocumentContent content) {
    Map<String, EditorNode> result = new LinkedHashMap<>();
    for (EditorNode node : nodes(content)) {
      if (node.blockId() != null) {
        result.put(node.blockId(), node);
      }
    }
    return result;
  }

  private static Map<String, Integer> nodeCounts(DocumentContent content) {
    Map<String, Integer> counts = new TreeMap<>();
    for (EditorNode node : nodes(content)) {
      counts.merge(node.type().getCode(), 1, Integer::sum);
    }
    return counts;
  }

  private static List<EditorNode> nodes(DocumentContent content) {
    List<EditorNode> result = new ArrayList<>();
    if (content == null) {
      return result;
    }
    ArrayDeque<EditorNode> stack = new ArrayDeque<>();
    stack.push(content.editor());
    while (!stack.isEmpty()) {
      EditorNode node = stack.pop();
      result.add(node);
      List<EditorNode> children = node.children();
      for (int i = children.size() - 1; i >= 0; i--) {
        stack.push(children.get(i));
      }
    }
    return result;
  }
}
