package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.DraftIssueCode;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.util.*;

/**
 * 仅在连续文字组内格式化，保留每一片段自身marks和外围文字。
 */
public final class SemanticText {
  /**
   * 格式化目标纯文本字段名。
   */
  private static final String TEXT_FIELD = "text";

  /**
   * 预期文本匹配次数字段名。
   */
  private static final String EXPECTED_OCCURRENCES_FIELD = "expectedOccurrences";

  /**
   * 新增行内样式列表字段名。
   */
  private static final String ADD_MARKS_FIELD = "addMarks";

  /**
   * 移除行内样式列表字段名。
   */
  private static final String REMOVE_MARKS_FIELD = "removeMarks";

  /**
   * 目标块身份字段的诊断路径。
   */
  private static final String BLOCK_ID_PATH = "/blockId";

  /**
   * 新增样式列表字段的诊断路径。
   */
  private static final String ADD_MARKS_PATH = "/addMarks";

  /**
   * 移除样式列表字段的诊断路径。
   */
  private static final String REMOVE_MARKS_PATH = "/removeMarks";

  /**
   * 预期匹配次数字段的诊断路径。
   */
  private static final String EXPECTED_OCCURRENCES_PATH = "/expectedOccurrences";

  private SemanticText() {}

  public static ContentEditOperation format(EditorNode target, Map<String, Object> input) {
    fields(
        input,
        TiptapAttributes.BLOCK_ID,
        TEXT_FIELD,
        EXPECTED_OCCURRENCES_FIELD,
        ADD_MARKS_FIELD,
        REMOVE_MARKS_FIELD);
    if (!Set.of(EditorNodeType.PARAGRAPH, EditorNodeType.HEADING, EditorNodeType.DETAILS_SUMMARY)
        .contains(target.type())) {
      throw error(DraftIssueCode.FORMAT_CONTAINER_INVALID, BLOCK_ID_PATH, "仅可格式化段落、标题或折叠标题中的文字。");
    }
    String needle = text(input, TEXT_FIELD);
    int expected = integer(input, EXPECTED_OCCURRENCES_FIELD, 1, 1, 10000);
    List<EditorMark> add = new ArrayList<>();
    for (Object raw :
        input.containsKey(ADD_MARKS_FIELD) ? list(input, ADD_MARKS_FIELD) : List.of()) {
      Map<String, Object> mark = object(raw);
      fields(mark, TiptapWireKeys.ATTRS);
      try {
        add.add(
            new EditorMark(
                text(mark, TiptapWireKeys.TYPE),
                mark.get(TiptapWireKeys.ATTRS) == null
                    ? null
                    : object(mark.get(TiptapWireKeys.ATTRS))));
      } catch (BusinessException invalid) {
        throw error(DraftIssueCode.MARK_INVALID, ADD_MARKS_PATH, "样式或其属性不符合原生规则。");
      }
    }
    List<?> remove =
        input.containsKey(REMOVE_MARKS_FIELD) ? list(input, REMOVE_MARKS_FIELD) : List.of();
    if (remove.stream()
        .anyMatch(
            value ->
                !(value instanceof String markCode)
                    || EditorMarkType.findByCode(markCode).isEmpty())) {
      throw error(DraftIssueCode.MARK_INVALID, REMOVE_MARKS_PATH, "移除列表只接受已知mark编码。");
    }
    if (add.isEmpty() && remove.isEmpty()) {
      throw error(DraftIssueCode.INVALID_ARGUMENT, ADD_MARKS_PATH, "必须明确增加或移除样式。");
    }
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
        EditorNode part = target.children().get(i++);
        run.add(part);
        joined.append(part.text());
      }
      List<Integer> matches = new ArrayList<>();
      int from = 0;
      int position;
      while ((position = joined.indexOf(needle, from)) >= 0) {
        matches.add(position);
        if (++count > expected) {
          throw error(
              DraftIssueCode.TEXT_MATCH_MISMATCH, EXPECTED_OCCURRENCES_PATH, "原文匹配次数超过预期，请重读消歧。");
        }
        from = position + needle.length();
      }
      result.addAll(rewriteRun(run, matches, needle, add, remove));
    }
    if (count != expected) {
      throw error(
          DraftIssueCode.TEXT_MATCH_MISMATCH,
          EXPECTED_OCCURRENCES_PATH,
          "原文匹配数量与预期不符；格式不能跨原子行内边界，请重读定位。");
    }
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
        int left = points.get(n);
        int right = points.get(n + 1);
        int absolute = offset + left;
        boolean selected =
            matches.stream()
                .anyMatch(match -> absolute >= match && absolute < match + needle.length());
        List<EditorMark> marks = part.marks();
        if (selected) {
          Map<String, EditorMark> byType = new LinkedHashMap<>();
          for (EditorMark mark : part.styles()) {
            if (!remove.contains(mark.type())) {
              byType.put(mark.type(), mark);
            }
          }
          for (EditorMark mark : add) {
            byType.put(mark.type(), mark);
          }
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
          throw error(
              DraftIssueCode.FORMAT_CONFLICT, ADD_MARKS_PATH, "命中范围现有格式与新格式不兼容；必须显式移除冲突样式。");
        }
      }
      offset += part.text().length();
    }
    return result;
  }
}
