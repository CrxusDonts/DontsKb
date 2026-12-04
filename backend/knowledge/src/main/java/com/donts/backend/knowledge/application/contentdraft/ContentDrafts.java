package com.donts.backend.knowledge.application.contentdraft;

import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.validation.UuidValidator;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.*;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditOperationType;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.content.TypedNodeBlockIds;
import com.donts.backend.knowledge.application.contentdraft.semantic.SemanticOperations;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 检查模型草稿的协议错误，再校验节点和全文；不写入文章。
 */
@Component
@RequiredArgsConstructor
public class ContentDrafts implements KnowledgeDraftApi {
  /**
   * 正式Markdown转换，不复制交换规则。
   */
  private final MarkdownExchangeService markdown;

  /**
   * 准备草稿时也校验资源归属，防止通过原生输入绕过检查。
   */
  private final DocumentAssetValidator assets;

  /**
   * 正文准备校验的根定位路径。
   */
  private static final String BODY_PATH = "/body";

  /**
   * 样式校验路径前缀。
   */
  private static final String MARKS_PATH_PREFIX = "/marks/";

  /**
   * 诊断预期约束中允许值集合的键名。
   */
  private static final String EXPECTED_ALLOWED_KEY = "allowed";

  /**
   * 诊断预期约束中数组类型的描述名。
   */
  private static final String EXPECTED_ARRAY_TYPE = "array";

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

  @Override
  public DraftResult prepare(String owner, String operation, String format, Object body) {
    return prepareBounded(owner, operation, format, body, 65536);
  }

  @Override
  public DraftResult prepareExpanded(String owner, String operation, String format, Object body) {
    return prepareBounded(owner, operation, format, body, 8 * 1024 * 1024);
  }

  private DraftResult prepareBounded(
      String owner, String operation, String format, Object body, int maxBytes) {
    try {
      UuidValidator.requireCanonical(operation);
      String encoded = JsonUtils.toJson(body);
      if (encoded.getBytes(StandardCharsets.UTF_8).length > maxBytes) {
        throw problem(
            DraftIssueCode.PAYLOAD_TOO_LARGE,
            BODY_PATH,
            "草稿超过当前准备预算；请缩小候选。",
            null,
            Map.of("maxBytes", maxBytes));
      }
      List<MarkdownWarning> warnings = List.of();
      EditorNode editor;
      DraftFormat parsedFormat = DraftFormat.findByCode(format).orElse(null);
      if (parsedFormat == DraftFormat.MARKDOWN) {
        if (!(body instanceof String text) || text.isBlank()) {
          throw problem(
              DraftIssueCode.INVALID_ARGUMENT,
              BODY_PATH,
              "Markdown必须是非空字符串。",
              null,
              Map.of(TiptapWireKeys.TYPE, "string"));
        }
        MarkdownImportResult imported = markdown.preview(owner, text);
        warnings = imported.warnings();
        editor = assignBlockIds(imported.content().editor(), BODY_PATH, operation);
      } else if (parsedFormat == DraftFormat.NATIVE) {
        editor = node(body, BODY_PATH, operation, 0);
      } else {
        throw problem(
            DraftIssueCode.UNSUPPORTED_FORMAT,
            "/format",
            "只支持markdown或native。",
            format,
            Map.of(
                EXPECTED_ALLOWED_KEY,
                List.of(DraftFormat.MARKDOWN.getCode(), DraftFormat.NATIVE.getCode())));
      }
      DocumentContent content = new DocumentContent(4, editor);
      assets.validateOwned(owner, content);
      return new DraftResult(content, List.of(), warnings);
    } catch (DraftProblem failure) {
      return new DraftResult(null, List.of(failure.issue), List.of());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.INVALID_INPUT
          && failure.getCode() != ErrorCode.PAYLOAD_TOO_LARGE) {
        throw failure;
      }
      DraftIssue issue =
          DraftIssue.of(
              DraftIssueCode.CONTENT_INVALID,
              BODY_PATH,
              "草稿不满足当前原生结构、属性、marks或全文预算；请按内容能力说明修正。",
              null,
              Map.of(TiptapWireKeys.SCHEMA_VERSION, 4));
      return new DraftResult(null, List.of(issue), List.of());
    }
  }

  private DraftOperations operationsBounded(String operation, Object input, int maxBytes) {
    try {
      if (!(input instanceof List<?> list)
          || list.size() > 100
          || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > maxBytes) {
        throw problem(
            DraftIssueCode.INVALID_ARGUMENT,
            "/operations",
            "operations必须是最多100项且在当前准备字节预算内的数组。",
            null,
            Map.of("maxItems", 100));
      }
      List<ContentEditOperation> result = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        String path = "/operations/" + index;
        Map<String, Object> entry = attributes(list.get(index), path);
        for (String field : List.of("nodes", "node", TiptapWireKeys.CONTENT)) {
          if (!entry.containsKey(field) || entry.get(field) == null) {
            continue;
          }
          Object raw = entry.get(field);
          if (field.equals("node")) {
            entry.put(field, node(raw, path + "/" + field, operation, 0));
          } else {
            if (!(raw instanceof List<?> nodes)) {
              throw problem(
                  DraftIssueCode.INVALID_ARGUMENT,
                  path + "/" + field,
                  "原生子内容必须为数组。",
                  null,
                  Map.of(TiptapWireKeys.TYPE, EXPECTED_ARRAY_TYPE));
            }
            List<EditorNode> typed = new ArrayList<>();
            for (int i = 0; i < nodes.size(); i++) {
              typed.add(node(nodes.get(i), path + "/" + field + "/" + i, operation, 0));
            }
            entry.put(field, typed);
          }
        }
        try {
          result.add(JsonUtils.fromJson(JsonUtils.toJson(entry), ContentEditOperation.class));
        } catch (RuntimeException failure) {
          throw problem(
              DraftIssueCode.CONTENT_INVALID,
              path,
              "操作类型、字段或标量不符合内容计划协议。",
              null,
              Map.of(EXPECTED_ALLOWED_KEY, ContentEditOperationType.codes()));
        }
      }
      return new DraftOperations(result, List.of());
    } catch (DraftProblem failure) {
      return new DraftOperations(List.of(), List.of(failure.issue));
    }
  }

  @Override
  public DraftOperations operations(
      String owner, String operation, Object input, DocumentContent base) {
    return operationsBounded(owner, operation, input, base, 65536);
  }

  @Override
  public DraftOperations operationsExpanded(
      String owner, String operation, Object input, DocumentContent base) {
    return operationsBounded(owner, operation, input, base, 8 * 1024 * 1024);
  }

  private DraftOperations operationsBounded(
      String owner, String operation, Object input, DocumentContent base, int maxBytes) {
    if (!SemanticOperations.containsSemantic(input)) {
      return operationsBounded(operation, input, maxBytes);
    }
    if (base == null) {
      DraftIssue issue =
          DraftIssue.of(DraftIssueCode.READ_REQUIRED, "/operations", "语义修改需要已读的当前原生正文。");
      return new DraftOperations(List.of(), List.of(issue));
    }
    return new SemanticOperations(
            operation,
            base,
            (index, raw) -> nativeForSemantics(owner, operation, index, raw, maxBytes))
        .compile(input, maxBytes);
  }

  private DraftOperations nativeForSemantics(
      String owner, String operation, int index, Map<String, Object> raw, int maxBytes) {
    String step =
        UUID.nameUUIDFromBytes((operation + ":step:" + index).getBytes(StandardCharsets.UTF_8))
            .toString();
    DraftOperations adapted = operationsBounded(step, List.of(raw), maxBytes);
    if (!adapted.issues().isEmpty()) {
      return adapted;
    }
    ContentEditOperation value = adapted.operations().getFirst();
    if (value instanceof ContentEditOperation.Insert insert && insert.markdown() != null) {
      DraftResult parsed = prepare(owner, step, DraftFormat.MARKDOWN.getCode(), insert.markdown());
      if (!parsed.issues().isEmpty()) {
        return new DraftOperations(List.of(), parsed.issues());
      }
      return new DraftOperations(
          List.of(
              new ContentEditOperation.Insert(
                  insert.parentBlockId(),
                  insert.beforeBlockId(),
                  parsed.content().editor().children(),
                  null)),
          List.of(),
          parsed.warnings());
    }
    return adapted;
  }

  private Map<String, Object> summaryCapabilities() {
    List<Map<String, String>> nodes =
        Arrays.stream(EditorNodeType.values())
            .map(type -> Map.of(TiptapWireKeys.TYPE, type.getCode(), "description", type.getDesc()))
            .toList();
    return Map.of(
        TiptapWireKeys.SCHEMA_VERSION,
        4,
        "formats",
        List.of(DraftFormat.MARKDOWN.getCode(), DraftFormat.NATIVE.getCode()),
        "nodes",
        nodes,
        TiptapWireKeys.MARKS,
        EditorMarkType.codes(),
        "limits",
        Map.of("maxInlineBytes", 65536, "maxDepth", 64),
        "rules",
        List.of(
            "所有容器必须满足原生父子结构；新块ID可省略，服务器稳定生成。",
            "heading.level为1..6；columns仅2/3列，ratios每项15..85且总和100；不允许嵌套分栏。",
            "表格行列不超过100；合并跨度必须覆盖合法网格；code mark与其他样式互斥。",
            "资源必须实际归本人且元数据匹配；图表源和预览成对，图形生成能力另查工具目录。"));
  }

  @Override
  public Map<String, Object> capabilities(String family) {
    Map<String, Object> result = new LinkedHashMap<>(summaryCapabilities());
    if (family != null && !CapabilityFamily.SUMMARY.getCode().equals(family)) {
      result.put("details", ContentCapabilities.details(family));
    }
    CapabilityFamily effective =
        CapabilityFamily.findByCode(family == null ? CapabilityFamily.SUMMARY.getCode() : family)
            .orElse(null);
    if (effective == CapabilityFamily.ALL || effective == CapabilityFamily.TEXT) {
      result.put("markDetails", ContentCapabilities.markDetails());
    }
    if (effective == CapabilityFamily.SUMMARY
        || effective == CapabilityFamily.ALL
        || effective == CapabilityFamily.TEXT
        || effective == CapabilityFamily.LIST
        || effective == CapabilityFamily.TABLE
        || effective == CapabilityFamily.LAYOUT) {
      result.put("semanticOperations", ContentCapabilities.operations());
    }
    return Collections.unmodifiableMap(result);
  }

  private EditorNode node(Object raw, String path, String operation, int depth) {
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
    Map<String, Object> attrs = attributes(values.get(TiptapWireKeys.ATTRS), path);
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
        children.add(node(list.get(index), path + "/content/" + index, operation, depth + 1));
      }
    }
    List<EditorMark> marks = marks(values, path);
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

  private static List<EditorMark> marks(Map<?, ?> values, String path) {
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
            attributes(m.get(TiptapWireKeys.ATTRS), path + MARKS_PATH_PREFIX + index);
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

  private static Map<String, Object> attributes(Object raw, String path) {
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

  private static EditorNode assignBlockIds(EditorNode node, String path, String operation) {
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

  private static String escape(String field) {
    return field.replace("~", "~0").replace("/", "~1");
  }

  private static DraftProblem problem(
      DraftIssueCode code,
      String path,
      String message,
      Object actual,
      Map<String, Object> expected) {
    DraftIssue issue = DraftIssue.of(code, path, message, actual, expected);
    return new DraftProblem(issue);
  }

  /**
   * 只在草稿适配内传播定位诊断，不能吞身份/资源等业务异常。
   */
  private static final class DraftProblem extends RuntimeException {
    /**
     * 安全的协议问题，不带底层异常或资产内容。
     */
    private final DraftIssue issue;

    private DraftProblem(DraftIssue issue) {
      this.issue = issue;
    }
  }
}
