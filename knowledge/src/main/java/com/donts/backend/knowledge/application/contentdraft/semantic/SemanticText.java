package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.util.*;

/**
 * 仅在连续文字组内格式化，保留每一片段自身marks和外围文字。
 */
public final class SemanticText {
  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_ADD_MARKS = "addMarks";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_REMOVE_MARKS = "removeMarks";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_ATTRS = "attrs";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_ADD_MARKS = "/addMarks";

  private SemanticText() {}

  public static ContentEditOperation format(EditorNode target, Map<String, Object> input) {
    fields(input, "blockId", "text", "expectedOccurrences", KEY_ADD_MARKS, KEY_REMOVE_MARKS);
    if (!Set.of(EditorNodeType.PARAGRAPH, EditorNodeType.HEADING, EditorNodeType.DETAILS_SUMMARY)
        .contains(target.type()))
      throw error("FORMAT_CONTAINER_INVALID", "/blockId", "仅可格式化段落、标题或折叠标题中的文字。");
    String needle = text(input, "text");
    int expected = integer(input, "expectedOccurrences", 1, 1, 10000);
    List<EditorMark> add = new ArrayList<>();
    for (Object raw : input.containsKey(KEY_ADD_MARKS) ? list(input, KEY_ADD_MARKS) : List.of()) {
      Map<String, Object> mark = object(raw);
      fields(mark, KEY_ATTRS);
      try {
        add.add(
            new EditorMark(
                text(mark, "type"),
                mark.get(KEY_ATTRS) == null ? null : object(mark.get(KEY_ATTRS))));
      } catch (BusinessException invalid) {
        throw error("MARK_INVALID", KEY_PATH_ADD_MARKS, "样式或其属性不符合原生规则。");
      }
    }
    List<?> remove =
        input.containsKey(KEY_REMOVE_MARKS) ? list(input, KEY_REMOVE_MARKS) : List.of();
    Set<String> known =
        Set.of("bold", "italic", "underline", "strike", "code", "link", "highlight", "textColor");
    if (remove.stream().anyMatch(value -> !known.contains(value)))
      throw error("MARK_INVALID", "/removeMarks", "移除列表只接受已知mark编码。");
    if (add.isEmpty() && remove.isEmpty())
      throw error("INVALID_ARGUMENT", KEY_PATH_ADD_MARKS, "必须明确增加或移除样式。");
    List<EditorNode> result = new ArrayList<>();
    int count = 0;
    for (int i = 0; i < target.children().size(); ) {
      EditorNode child = target.children().get(i);
      if (!(child instanceof TextNode)) {
        result.add(child);
        i++;
        continue;
      }
      List<EditorNode> run = new ArrayList<>();
      StringBuilder joined = new StringBuilder();
      while (i < target.children().size() && target.children().get(i) instanceof TextNode) {
        var part = target.children().get(i++);
        run.add(part);
        joined.append(part.text());
      }
      List<Integer> matches = new ArrayList<>();
      int from = 0, position;
      while ((position = joined.indexOf(needle, from)) >= 0) {
        matches.add(position);
        if (++count > expected)
          throw error("TEXT_MATCH_MISMATCH", "/expectedOccurrences", "原文匹配次数超过预期，请重读消歧。");
        from = position + needle.length();
      }
      result.addAll(rewriteRun(run, matches, needle, add, remove));
    }
    if (count != expected)
      throw error("TEXT_MATCH_MISMATCH", "/expectedOccurrences", "原文匹配数量与预期不符；格式不能跨原子行内边界，请重读定位。");
    return new ContentEditOperation.Content(target.blockId(), result);
  }

  private static List<EditorNode> rewriteRun(
      List<EditorNode> run,
      List<Integer> matches,
      String needle,
      List<EditorMark> add,
      List<?> remove) {
    List<EditorNode> result = new ArrayList<>();
    int offset = 0;
    for (EditorNode part : run) {
      TreeSet<Integer> boundaries = new TreeSet<>(List.of(0, part.text().length()));
      for (int match : matches) {
        boundaries.add(Math.clamp(match - offset, 0, part.text().length()));
        boundaries.add(Math.clamp(match + needle.length() - offset, 0, part.text().length()));
      }
      List<Integer> points = new ArrayList<>(boundaries);
      for (int n = 0; n + 1 < points.size(); n++) {
        int left = points.get(n), right = points.get(n + 1), absolute = offset + left;
        boolean selected =
            matches.stream()
                .anyMatch(match -> absolute >= match && absolute < match + needle.length());
        List<EditorMark> marks = part.marks();
        if (selected) {
          var byType = new LinkedHashMap<String, EditorMark>();
          for (var mark : part.styles())
            if (!remove.contains(mark.type())) byType.put(mark.type(), mark);
          for (var mark : add) byType.put(mark.type(), mark);
          marks = List.copyOf(byType.values());
        }
        try {
          result.add(
              left == 0 && right == part.text().length() && !selected
                  ? part
                  : new TextNode(
                      ((TextNode) part).attributes(),
                      part.text().substring(left, right),
                      null,
                      marks));
        } catch (BusinessException invalid) {
          throw error("FORMAT_CONFLICT", KEY_PATH_ADD_MARKS, "命中范围现有格式与新格式不兼容；必须显式移除冲突样式。");
        }
      }
      offset += part.text().length();
    }
    return result;
  }
}
