package com.donts.backend.knowledge.application.contentdraft;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.draft.DraftIssueCode;
import com.donts.backend.knowledge.application.content.TypedNodeBlockIds;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.experimental.Accessors;

/**
 * 原生草稿 JSON 对象的结构解析、确定性块身份补齐与 JSON Pointer 协议诊断器。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class DraftNodeParser {
  /**
   * 样式校验路径前缀。
   */
  private static final String MARKS_PATH_PREFIX = "/marks/";

  /**
   * 诊断预期约束中允许值集合的键名。
   */
  static final String EXPECTED_ALLOWED_KEY = "allowed";

  /**
   * 诊断预期约束中数组类型的描述名。
   */
  static final String EXPECTED_ARRAY_TYPE = "array";

  /**
   * 原生协议的明确字段；未知内容不能静默丢弃。
   */
  private static final Set<String> FIELDS =
      Set.of(
          TiptapWireKeys.TYPE,
          TiptapWireKeys.ATTRS,
          TiptapWireKeys.TEXT,
          TiptapWireKeys.CONTENT,
          TiptapWireKeys.MARKS);

  /**
   * 无块身份的根与行内节点。
   */
  private static final Set<EditorNodeType> INLINE =
      Set.of(
          EditorNodeType.DOC,
          EditorNodeType.TEXT,
          EditorNodeType.HARD_BREAK,
          EditorNodeType.INTERNAL_LINK);

  static EditorNode parseNode(Object raw, String path, String operation, int depth) {
    if (depth > 64 || !(raw instanceof Map<?, ?> values)) {
      throw problem(
          DraftIssueCode.CONTENT_INVALID, path, "节点必须是有界原生对象。", null, Map.of("maxDepth", 64));
    }
    for (Object field : values.keySet()) {
      if (!(field instanceof String name) || !FIELDS.contains(name)) {
        throw problem(
            DraftIssueCode.UNKNOWN_FIELD,
            path + "/" + escape(String.valueOf(field)),
            "原生节点含未知字段。",
            null,
            Map.of(EXPECTED_ALLOWED_KEY, FIELDS));
      }
    }
    EditorNodeType type;
    try {
      type =
          EditorNodeType.fromCode(
              values.get(TiptapWireKeys.TYPE) instanceof String name ? name : null);
    } catch (BusinessException invalid) {
      throw problem(
          DraftIssueCode.UNSUPPORTED_NODE,
          path + "/type",
          "使用能力目录中的节点类型。",
          null,
          Map.of(TiptapWireKeys.SCHEMA_VERSION, 4));
    }
    Map<String, Object> attrs = parseAttributes(values.get(TiptapWireKeys.ATTRS), path);
    if (!INLINE.contains(type) && !attrs.containsKey(TiptapAttributes.BLOCK_ID)) {
      attrs.put(
          TiptapAttributes.BLOCK_ID,
          UUID.nameUUIDFromBytes((operation + ":" + path).getBytes(StandardCharsets.UTF_8))
              .toString());
    }
    diagnose(type, attrs, path);
    List<EditorNode> children = null;
    if (values.containsKey(TiptapWireKeys.CONTENT)) {
      if (!(values.get(TiptapWireKeys.CONTENT) instanceof List<?> list)) {
        throw problem(
            DraftIssueCode.INVALID_ARGUMENT,
            path + "/content",
            "content必须是数组。",
            null,
            Map.of(TiptapWireKeys.TYPE, EXPECTED_ARRAY_TYPE));
      }
      children = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        children.add(parseNode(list.get(index), path + "/content/" + index, operation, depth + 1));
      }
    }
    List<EditorMark> marks = parseMarks(values, path);
    if (values.get(TiptapWireKeys.TEXT) != null
        && !(values.get(TiptapWireKeys.TEXT) instanceof String)) {
      throw problem(
          DraftIssueCode.INVALID_ARGUMENT,
          path + "/text",
          "text必须是字符串。",
          null,
          Map.of(TiptapWireKeys.TYPE, "string"));
    }
    try {
      return TiptapNodes.node(
          type,
          attrs.isEmpty() && !values.containsKey(TiptapWireKeys.ATTRS) ? null : attrs,
          (String) values.get(TiptapWireKeys.TEXT),
          children,
          marks);
    } catch (BusinessException invalid) {
      throw problem(
          DraftIssueCode.CONTENT_INVALID,
          path,
          "该节点的属性或子结构不合法；保留用户内容并按当前类型规则修正。",
          null,
          Map.of("nodeType", type.getCode()));
    }
  }

  static Map<String, Object> parseAttributes(Object raw, String path) {
    Map<String, Object> result = new LinkedHashMap<>();
    if (raw == null) {
      return result;
    }
    if (!(raw instanceof Map<?, ?> values)) {
      throw problem(
          DraftIssueCode.INVALID_ARGUMENT,
          path + "/attrs",
          "attrs必须是对象。",
          null,
          Map.of(TiptapWireKeys.TYPE, "object"));
    }
    for (Map.Entry<?, ?> entry : values.entrySet()) {
      if (!(entry.getKey() instanceof String name)) {
        throw problem(
            DraftIssueCode.INVALID_ARGUMENT, path + "/attrs", "属性名必须是字符串。", null, Map.of());
      }
      result.put(name, entry.getValue());
    }
    return result;
  }

  static EditorNode assignBlockIds(EditorNode node, String path, String operation) {
    String nextId =
        INLINE.contains(node.type())
            ? null
            : UUID.nameUUIDFromBytes((operation + ":" + path).getBytes(StandardCharsets.UTF_8))
                .toString();
    List<EditorNode> children = null;
    if (node.content() != null) {
      children = new ArrayList<>(node.content().size());
      for (int index = 0; index < node.content().size(); index++) {
        children.add(
            assignBlockIds(node.content().get(index), path + "/content/" + index, operation));
      }
    }
    return TypedNodeBlockIds.withBlockId(node, nextId, children);
  }

  static DraftProblem problem(
      DraftIssueCode code,
      String path,
      String message,
      Object actual,
      Map<String, Object> expected) {
    DraftIssue issue = DraftIssue.of(code, path, message, actual, expected);
    return new DraftProblem(issue);
  }

  private static List<EditorMark> parseMarks(Map<?, ?> values, String path) {
    List<EditorMark> marks = null;
    if (values.containsKey(TiptapWireKeys.MARKS)) {
      if (!(values.get(TiptapWireKeys.MARKS) instanceof List<?> list)) {
        throw problem(
            DraftIssueCode.INVALID_ARGUMENT,
            path + "/marks",
            "marks必须是数组。",
            null,
            Map.of(TiptapWireKeys.TYPE, EXPECTED_ARRAY_TYPE));
      }
      marks = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        Object mark = list.get(index);
        if (!(mark instanceof Map<?, ?> m)
            || !(m.get(TiptapWireKeys.TYPE) instanceof String markType)
            || !Set.of(TiptapWireKeys.TYPE, TiptapWireKeys.ATTRS).containsAll(m.keySet())) {
          throw problem(
              DraftIssueCode.MARK_INVALID,
              path + MARKS_PATH_PREFIX + index,
              "样式对象不合法。",
              null,
              Map.of(TiptapWireKeys.SCHEMA_VERSION, 4));
        }
        Map<String, Object> markAttrs =
            parseAttributes(m.get(TiptapWireKeys.ATTRS), path + MARKS_PATH_PREFIX + index);
        try {
          marks.add(new EditorMark(markType, markAttrs));
        } catch (BusinessException invalid) {
          throw problem(
              DraftIssueCode.MARK_INVALID,
              path + MARKS_PATH_PREFIX + index,
              "样式类别、链接或颜色不合法。",
              null,
              Map.of(TiptapWireKeys.SCHEMA_VERSION, 4));
        }
      }
    }
    return marks;
  }

  private static void diagnose(EditorNodeType type, Map<String, Object> attrs, String path) {
    if (type == EditorNodeType.COLUMNS
        && attrs.get(TiptapAttributes.RATIOS) instanceof List<?> ratios) {
      boolean integers =
          ratios.stream()
              .allMatch(value -> value instanceof Number n && n.doubleValue() == n.intValue());
      if (integers && ratios.stream().mapToInt(value -> ((Number) value).intValue()).sum() != 100) {
        throw problem(
            DraftIssueCode.COLUMN_RATIOS_SUM_INVALID,
            path + "/attrs/ratios",
            "分栏比例之和必须为100。",
            ratios.size() <= 3 ? ratios : null,
            Map.of("sum", 100));
      }
    }
    if (type == EditorNodeType.HEADING && attrs.containsKey(TiptapAttributes.LEVEL)) {
      Object level = attrs.get(TiptapAttributes.LEVEL);
      if (!(level instanceof Number n)
          || n.doubleValue() != n.intValue()
          || n.intValue() < 1
          || n.intValue() > 6) {
        throw problem(
            DraftIssueCode.HEADING_LEVEL_INVALID,
            path + "/attrs/level",
            "标题等级必须为1到6的整数。",
            level instanceof Number ? level : null,
            Map.of("minimum", 1, "maximum", 6, TiptapWireKeys.TYPE, "integer"));
      }
    }
  }

  private static String escape(String field) {
    return field.replace("~", "~0").replace("/", "~1");
  }

  /**
   * 只在草稿适配内传播定位诊断，不能吞身份/资源等业务异常。
   */
  @Getter
  @Accessors(fluent = true)
  static final class DraftProblem extends RuntimeException {
    /**
     * 安全的协议问题，不带底层异常或资产内容。
     */
    private final DraftIssue issue;

    DraftProblem(DraftIssue issue) {
      this.issue = issue;
    }
  }
}
