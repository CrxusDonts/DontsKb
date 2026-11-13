package com.donts.backend.knowledge.application.contentdraft;

import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.draft.*;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentdraft.semantic.SemanticOperations;
import com.donts.backend.knowledge.application.exchange.MarkdownExchangeService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 不信任模型结构：定位协议错误后复用类型化节点与全文权威校验，不写文章。
 */
@Component
@RequiredArgsConstructor
public class ContentDrafts implements KnowledgeDraftApi {
  /**
   * 紧凑能力目录视图。
   */
  private static final String SUMMARY = "summary";

  /**
   * 正式Markdown转换，不复制交换规则。
   */
  private final MarkdownExchangeService markdown;

  /**
   * 准备阶段也校验资源归属，不能借原生输入绕过资产边界。
   */
  private final DocumentAssetValidator assets;

  /**
   * 协议稳定字段或诊断类别：type。
   */
  private static final String TYPE = "type";

  /**
   * 协议稳定字段或诊断类别：attrs。
   */
  private static final String ATTRS = "attrs";

  /**
   * 协议稳定字段或诊断类别：text。
   */
  private static final String TEXT = "text";

  /**
   * 协议稳定字段或诊断类别：content。
   */
  private static final String CONTENT = "content";

  /**
   * 协议稳定字段或诊断类别：marks。
   */
  private static final String MARKS = "marks";

  /**
   * 协议稳定字段或诊断类别：/body。
   */
  private static final String BODY_PATH = "/body";

  /**
   * 协议稳定字段或诊断类别：markdown。
   */
  private static final String MARKDOWN = "markdown";

  /**
   * 协议稳定字段或诊断类别：native。
   */
  private static final String NATIVE = "native";

  /**
   * 协议稳定字段或诊断类别：INVALID_ARGUMENT。
   */
  private static final String INVALID_ARGUMENT = "INVALID_ARGUMENT";

  /**
   * 协议稳定字段或诊断类别：CONTENT_INVALID。
   */
  private static final String CONTENT_INVALID = "CONTENT_INVALID";

  /**
   * 协议稳定字段或诊断类别：schemaVersion。
   */
  private static final String SCHEMA_VERSION = "schemaVersion";

  /**
   * 协议稳定字段或诊断类别：blockId。
   */
  private static final String BLOCK_ID = "blockId";

  /**
   * 协议稳定字段或诊断类别：/marks/。
   */
  private static final String MARK_PATH = "/marks/";

  /**
   * 协议描述字段。
   */
  private static final String ALLOWED = "allowed";

  /**
   * 协议描述字段。
   */
  private static final String ARRAY = "array";

  /**
   * 原生协议的明确字段；未知内容不能静默丢弃。
   */
  private static final Set<String> FIELDS = Set.of(TYPE, ATTRS, TEXT, CONTENT, MARKS);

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
      UUID.fromString(operation);
      String encoded = JsonUtils.toJson(body);
      if (encoded.getBytes(StandardCharsets.UTF_8).length > maxBytes) {
        throw problem(
            "PAYLOAD_TOO_LARGE",
            BODY_PATH,
            "草稿超过当前准备预算；请缩小候选。",
            null,
            Map.of("maxBytes", maxBytes));
      }
      List<MarkdownWarning> warnings = List.of();
      Object nativeBody = body;
      if (MARKDOWN.equals(format)) {
        if (!(body instanceof String text) || text.isBlank()) {
          throw problem(
              INVALID_ARGUMENT, BODY_PATH, "Markdown必须是非空字符串。", null, Map.of(TYPE, "string"));
        }
        MarkdownImportResult imported = markdown.preview(owner, (String) body);
        nativeBody =
            JsonUtils.fromJson(JsonUtils.toJson(imported.content().editor()), Object.class);
        warnings = imported.warnings();
        nativeBody = withoutIds(nativeBody);
      } else if (!NATIVE.equals(format)) {
        throw problem(
            "UNSUPPORTED_FORMAT",
            "/format",
            "只支持markdown或native。",
            format,
            Map.of(ALLOWED, List.of(MARKDOWN, NATIVE)));
      }
      EditorNode editor = node(nativeBody, BODY_PATH, operation, 0);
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
          new DraftIssue(
              CONTENT_INVALID,
              BODY_PATH,
              "草稿不满足当前原生结构、属性、marks或全文预算；请按内容能力说明修正。",
              null,
              Map.of(SCHEMA_VERSION, 4));
      return new DraftResult(null, List.of(issue), List.of());
    }
  }

  @Override
  public DraftOperations operations(String operation, Object input) {
    return operationsBounded(operation, input, 65536);
  }

  private DraftOperations operationsBounded(String operation, Object input, int maxBytes) {
    try {
      if (!(input instanceof List<?> list)
          || list.size() > 100
          || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > maxBytes) {
        throw problem(
            INVALID_ARGUMENT,
            "/operations",
            "operations必须是最多100项且在当前准备字节预算内的数组。",
            null,
            Map.of("maxItems", 100));
      }
      List<ContentEditOperation> result = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        String path = "/operations/" + index;
        Map<String, Object> entry = attributes(list.get(index), path);
        for (String field : List.of("nodes", "node", CONTENT)) {
          if (!entry.containsKey(field) || entry.get(field) == null) {
            continue;
          }
          Object raw = entry.get(field);
          if (field.equals("node")) {
            entry.put(field, node(raw, path + "/" + field, operation, 0));
          } else {
            if (!(raw instanceof List<?> nodes)) {
              throw problem(
                  INVALID_ARGUMENT, path + "/" + field, "原生子内容必须为数组。", null, Map.of(TYPE, ARRAY));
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
              CONTENT_INVALID,
              path,
              "操作类型、字段或标量不符合内容计划协议。",
              null,
              Map.of(
                  ALLOWED,
                  List.of(
                      "insert_blocks",
                      "replace_block",
                      "set_content",
                      "set_attributes",
                      "replace_text",
                      "move_blocks",
                      "delete_blocks")));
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
          new DraftIssue("READ_REQUIRED", "/operations", "语义修改需要已读的当前原生正文。", null, Map.of());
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
    if (!adapted.issues().isEmpty()) return adapted;
    ContentEditOperation value = adapted.operations().getFirst();
    if (value instanceof ContentEditOperation.Insert insert && insert.markdown() != null) {
      DraftResult parsed = prepare(owner, step, "markdown", insert.markdown());
      if (!parsed.issues().isEmpty()) return new DraftOperations(List.of(), parsed.issues());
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

  @Override
  public Map<String, Object> capabilities() {
    List<Map<String, String>> nodes =
        Arrays.stream(EditorNodeType.values())
            .map(type -> Map.of(TYPE, type.getCode(), "description", type.getDesc()))
            .toList();
    return Map.of(
        SCHEMA_VERSION,
        4,
        "formats",
        List.of(MARKDOWN, NATIVE),
        "nodes",
        nodes,
        MARKS,
        List.of("bold", "italic", "strike", "underline", "code", "link", "highlight", "textColor"),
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
    Map<String, Object> result = new LinkedHashMap<>(capabilities());
    if (family != null && !family.equals(SUMMARY))
      result.put("details", ContentCapabilities.details(family));
    if (Set.of("all", TEXT).contains(family == null ? SUMMARY : family))
      result.put("markDetails", ContentCapabilities.markDetails());
    if (family == null
        || Set.of(SUMMARY, "all", "text", "list", "table", "layout").contains(family))
      result.put("semanticOperations", ContentCapabilities.operations());
    return Collections.unmodifiableMap(result);
  }

  private EditorNode node(Object raw, String path, String operation, int depth) {
    if (depth > 64 || !(raw instanceof Map<?, ?> values)) {
      throw problem(CONTENT_INVALID, path, "节点必须是有界原生对象。", null, Map.of("maxDepth", 64));
    }
    for (Object field : values.keySet()) {
      if (!(field instanceof String name) || !FIELDS.contains(name)) {
        throw problem(
            "UNKNOWN_FIELD",
            path + "/" + escape(String.valueOf(field)),
            "原生节点含未知字段。",
            null,
            Map.of(ALLOWED, FIELDS));
      }
    }
    EditorNodeType type;
    try {
      type = EditorNodeType.fromCode(values.get(TYPE) instanceof String name ? name : null);
    } catch (BusinessException invalid) {
      throw problem(
          "UNSUPPORTED_NODE", path + "/type", "使用能力目录中的节点类型。", null, Map.of(SCHEMA_VERSION, 4));
    }
    Map<String, Object> attrs = attributes(values.get(ATTRS), path);
    if (!INLINE.contains(type) && !attrs.containsKey(BLOCK_ID)) {
      attrs.put(
          BLOCK_ID,
          UUID.nameUUIDFromBytes((operation + ":" + path).getBytes(StandardCharsets.UTF_8))
              .toString());
    }
    diagnose(type, attrs, path);
    List<EditorNode> children = null;
    if (values.containsKey(CONTENT)) {
      if (!(values.get(CONTENT) instanceof List<?> list)) {
        throw problem(
            INVALID_ARGUMENT, path + "/content", "content必须是数组。", null, Map.of(TYPE, ARRAY));
      }
      children = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        children.add(node(list.get(index), path + "/content/" + index, operation, depth + 1));
      }
    }
    List<EditorMark> marks = marks(values, path);
    if (values.get(TEXT) != null && !(values.get(TEXT) instanceof String)) {
      throw problem(INVALID_ARGUMENT, path + "/text", "text必须是字符串。", null, Map.of(TYPE, "string"));
    }
    try {
      return TiptapNodes.node(
          type,
          attrs.isEmpty() && !values.containsKey(ATTRS) ? null : attrs,
          (String) values.get(TEXT),
          children,
          marks);
    } catch (BusinessException invalid) {
      throw problem(
          CONTENT_INVALID,
          path,
          "该节点的属性或子结构不合法；保留用户内容并按当前类型规则修正。",
          null,
          Map.of("nodeType", type.getCode()));
    }
  }

  private static List<EditorMark> marks(Map<?, ?> values, String path) {
    List<EditorMark> marks = null;
    if (values.containsKey(MARKS)) {
      if (!(values.get(MARKS) instanceof List<?> list)) {
        throw problem(INVALID_ARGUMENT, path + "/marks", "marks必须是数组。", null, Map.of(TYPE, ARRAY));
      }
      marks = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        Object mark = list.get(index);
        if (!(mark instanceof Map<?, ?> m)
            || !(m.get(TYPE) instanceof String markType)
            || !Set.of(TYPE, ATTRS).containsAll(m.keySet())) {
          throw problem(
              "MARK_INVALID",
              path + MARK_PATH + index,
              "样式对象不合法。",
              null,
              Map.of(SCHEMA_VERSION, 4));
        }
        Map<String, Object> markAttrs = attributes(m.get(ATTRS), path + MARK_PATH + index);
        try {
          marks.add(new EditorMark(markType, markAttrs));
        } catch (BusinessException invalid) {
          throw problem(
              "MARK_INVALID",
              path + MARK_PATH + index,
              "样式类别、链接或颜色不合法。",
              null,
              Map.of(SCHEMA_VERSION, 4));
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
      throw problem(INVALID_ARGUMENT, path + "/attrs", "attrs必须是对象。", null, Map.of(TYPE, "object"));
    }
    for (Map.Entry<?, ?> entry : values.entrySet()) {
      if (!(entry.getKey() instanceof String name)) {
        throw problem(INVALID_ARGUMENT, path + "/attrs", "属性名必须是字符串。", null, Map.of());
      }
      result.put(name, entry.getValue());
    }
    return result;
  }

  private static void diagnose(EditorNodeType type, Map<String, Object> attrs, String path) {
    if (type == EditorNodeType.COLUMNS && attrs.get("ratios") instanceof List<?> ratios) {
      boolean integers =
          ratios.stream()
              .allMatch(value -> value instanceof Number n && n.doubleValue() == n.intValue());
      if (integers && ratios.stream().mapToInt(value -> ((Number) value).intValue()).sum() != 100) {
        throw problem(
            "COLUMN_RATIOS_SUM_INVALID",
            path + "/attrs/ratios",
            "分栏比例之和必须为100。",
            ratios.size() <= 3 ? ratios : null,
            Map.of("sum", 100));
      }
    }
    if (type == EditorNodeType.HEADING && attrs.containsKey("level")) {
      Object level = attrs.get("level");
      if (!(level instanceof Number n)
          || n.doubleValue() != n.intValue()
          || n.intValue() < 1
          || n.intValue() > 6) {
        throw problem(
            "HEADING_LEVEL_INVALID",
            path + "/attrs/level",
            "标题等级必须为1到6的整数。",
            level instanceof Number ? level : null,
            Map.of("minimum", 1, "maximum", 6, TYPE, "integer"));
      }
    }
  }

  private static Object withoutIds(Object raw) {
    if (raw instanceof Map<?, ?> values) {
      Map<String, Object> copy = new LinkedHashMap<>();
      for (Map.Entry<?, ?> entry : values.entrySet()) {
        if (!entry.getKey().equals(BLOCK_ID)) {
          copy.put((String) entry.getKey(), withoutIds(entry.getValue()));
        }
      }
      return copy;
    }
    if (raw instanceof List<?> values) {
      return values.stream().map(ContentDrafts::withoutIds).toList();
    }
    return raw;
  }

  private static String escape(String field) {
    return field.replace("~", "~0").replace("/", "~1");
  }

  private static DraftProblem problem(
      String code, String path, String message, Object actual, Map<String, Object> expected) {
    DraftIssue issue = new DraftIssue(code, path, message, actual, expected);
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
