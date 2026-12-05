package com.donts.backend.knowledge.application.contentdraft;

import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.CapabilityFamily;
import com.donts.backend.knowledge.api.draft.DraftFormat;
import com.donts.backend.knowledge.application.contentdraft.semantic.ColumnsEditAction;
import com.donts.backend.knowledge.application.contentdraft.semantic.ListEditAction;
import com.donts.backend.knowledge.application.contentdraft.semantic.SemanticOperationType;
import com.donts.backend.knowledge.application.contentdraft.semantic.TableEditAction;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import com.donts.backend.knowledge.domain.content.editor.service.EditorSchema;
import java.lang.reflect.RecordComponent;
import java.util.*;

/**
 * 原生类型的可查询说明；例子实际构造成类型化节点，最终规则仍由节点执行。
 */
public final class ContentCapabilities {
  /**
   * 能力说明中的属性列表键名（同时对应节点记录的属性访问方法名）。
   */
  private static final String SCHEMA_ATTRIBUTES = "attributes";

  /**
   * 能力说明中操作允许字段列表的键名。
   */
  private static final String SCHEMA_FIELDS = "fields";

  /**
   * 能力说明中约束规则描述的键名。
   */
  private static final String SCHEMA_RULE = "rule";

  /**
   * 能力说明中支持动作列表的键名。
   */
  private static final String SCHEMA_ACTIONS = "actions";

  /**
   * 语义动作字段名。
   */
  private static final String ACTION_FIELD = "action";

  /**
   * 列表或表格位置索引字段名。
   */
  private static final String INDEX_FIELD = "index";

  /**
   * 分栏映射输入字段名。
   */
  private static final String COLUMNS_FIELD = "columns";

  /**
   * 能力示例使用的内部链接目标文档示例标识。
   */
  private static final String EXAMPLE_TARGET_DOCUMENT_ID = "11111111-1111-4111-8111-111111111111";

  /**
   * 能力示例使用的私有资源示例标识。
   */
  private static final String EXAMPLE_ASSET_ID = "22222222-2222-4222-8222-222222222222";

  /**
   * 能力示例使用的图表预览资源示例标识。
   */
  private static final String EXAMPLE_PREVIEW_ASSET_ID = "33333333-3333-4333-8333-333333333333";

  private ContentCapabilities() {}

  public static Map<String, Object> summary() {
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

  public static List<Map<String, Object>> details(String family) {
    CapabilityFamily requested =
        CapabilityFamily.findByCode(family)
            .filter(candidate -> candidate == CapabilityFamily.ALL || candidate.isNodeFamily())
            .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
    List<Map<String, Object>> result = new ArrayList<>();
    for (EditorNodeType type : EditorNodeType.values()) {
      CapabilityFamily group = familyOf(type);
      if (requested != CapabilityFamily.ALL && requested != group) {
        continue;
      }
      EditorNode example = example(type);
      List<String> attributes;
      try {
        Class<?> attributeType = example.getClass().getMethod(SCHEMA_ATTRIBUTES).getReturnType();
        attributes =
            Arrays.stream(attributeType.getRecordComponents())
                .map(RecordComponent::getName)
                .toList();
      } catch (ReflectiveOperationException failure) {
        throw new IllegalStateException("Native attribute contract missing", failure);
      }
      result.add(
          Map.of(
              TiptapWireKeys.TYPE,
              type.getCode(),
              "description",
              type.getDesc(),
              "family",
              group.getCode(),
              SCHEMA_ATTRIBUTES,
              attributes,
              "example",
              example,
              "childrenRule",
              children(type)));
    }
    return List.copyOf(result);
  }

  public static Map<String, Object> operations() {
    return Map.of(
        SemanticOperationType.FORMAT_TEXT.getCode(),
        Map.of(
            SCHEMA_FIELDS,
            List.of(
                TiptapAttributes.BLOCK_ID,
                TiptapWireKeys.TEXT,
                "expectedOccurrences",
                "addMarks",
                "removeMarks"),
            SCHEMA_RULE,
            "在连续文字组内精准命中；expectedOccurrences缺省1；保留外围marks，不跨原子节点。"),
        SemanticOperationType.CONVERT_BLOCK.getCode(),
        Map.of(
            SCHEMA_FIELDS,
            List.of(TiptapAttributes.BLOCK_ID, TiptapAttributes.KIND, TiptapAttributes.LEVEL),
            "kinds",
            List.of(EditorNodeType.PARAGRAPH.getCode(), EditorNodeType.HEADING.getCode())),
        SemanticOperationType.WRAP_BLOCKS.getCode(),
        Map.of(
            SCHEMA_FIELDS,
            List.of(
                "blockIds",
                TiptapAttributes.KIND,
                "summary",
                "variant",
                COLUMNS_FIELD,
                TiptapAttributes.RATIOS,
                TiptapAttributes.START),
            "kinds",
            List.of(
                EditorNodeType.BLOCKQUOTE.getCode(),
                EditorNodeType.CALLOUT.getCode(),
                EditorNodeType.DETAILS.getCode(),
                EditorNodeType.COLUMNS.getCode(),
                EditorNodeType.BULLET_LIST.getCode(),
                EditorNodeType.ORDERED_LIST.getCode(),
                EditorNodeType.TASK_LIST.getCode())),
        SemanticOperationType.UNWRAP_BLOCK.getCode(),
        Map.of(
            SCHEMA_FIELDS,
            List.of(TiptapAttributes.BLOCK_ID),
            SCHEMA_RULE,
            "保留全部原子树；折叠标题转为段落保留，分栏按列顺序展开。"),
        SemanticOperationType.EDIT_LIST.getCode(),
        Map.of(
            SCHEMA_ACTIONS,
            ListEditAction.codes(),
            SCHEMA_FIELDS,
            List.of(
                TiptapAttributes.BLOCK_ID,
                ACTION_FIELD,
                TiptapAttributes.KIND,
                TiptapAttributes.START,
                INDEX_FIELD,
                "itemId",
                TiptapWireKeys.TEXT,
                TiptapAttributes.CHECKED)),
        SemanticOperationType.EDIT_COLUMNS.getCode(),
        Map.of(
            SCHEMA_ACTIONS,
            ColumnsEditAction.codes(),
            SCHEMA_FIELDS,
            List.of(
                TiptapAttributes.BLOCK_ID, ACTION_FIELD, COLUMNS_FIELD, TiptapAttributes.RATIOS),
            SCHEMA_RULE,
            "columns是块ID数组的数组，必须完整且恰好覆盖原直接子块；不允许隐式删除正文。"),
        SemanticOperationType.EDIT_TABLE.getCode(),
        Map.of(
            SCHEMA_ACTIONS,
            TableEditAction.codes(),
            SCHEMA_FIELDS,
            List.of(
                TiptapAttributes.BLOCK_ID,
                ACTION_FIELD,
                "cellId",
                "cellIds",
                TiptapWireKeys.CONTENT,
                INDEX_FIELD,
                "row",
                "column",
                "rowCount",
                "columnCount",
                "header",
                "width",
                TiptapAttributes.ALIGN),
            SCHEMA_RULE,
            "索引从0开始；矩形不可截断已有跨度；每步根据当时网格；合并保留原生子块和身份。"));
  }

  public static List<Map<String, Object>> markDetails() {
    List<Map<String, Object>> result = new ArrayList<>();
    for (EditorMarkType markType : EditorMarkType.values()) {
      Map<String, Object> detail = new LinkedHashMap<>();
      detail.put(TiptapWireKeys.TYPE, markType.getCode());
      Map<String, Object> attrs = Map.of();
      switch (markType) {
        case HIGHLIGHT, TEXT_COLOR -> {
          List<String> colors = EditorSchema.allowedColors(markType).stream().sorted().toList();
          detail.put("colors", colors);
          attrs = Map.of(EditorMark.COLOR, colors.getFirst());
          detail.put(SCHEMA_ATTRIBUTES, List.of(EditorMark.COLOR));
        }
        case LINK -> {
          attrs = Map.of(EditorMark.HREF, "https://example.org/");
          detail.put(
              SCHEMA_ATTRIBUTES,
              List.of(
                  EditorMark.HREF,
                  EditorMark.TARGET,
                  EditorMark.REL,
                  EditorMark.CSS_CLASS,
                  EditorMark.TITLE));
          detail.put(SCHEMA_RULE, "沿原生安全href；标题/rel/class最多2048字，target仅原生四种值。");
        }
        default -> detail.put(SCHEMA_ATTRIBUTES, List.of());
      }
      detail.put("example", new EditorMark(markType.getCode(), attrs));
      result.add(Collections.unmodifiableMap(detail));
    }
    return List.copyOf(result);
  }

  private static CapabilityFamily familyOf(EditorNodeType type) {
    return switch (type) {
      case BULLET_LIST, ORDERED_LIST, TASK_LIST, LIST_ITEM, TASK_ITEM -> CapabilityFamily.LIST;
      case TABLE, TABLE_ROW, TABLE_CELL, TABLE_HEADER -> CapabilityFamily.TABLE;
      case CALLOUT,
          DETAILS,
          DETAILS_SUMMARY,
          DETAILS_CONTENT,
          COLUMN,
          COLUMNS,
          BLOCKQUOTE,
          HORIZONTAL_RULE ->
          CapabilityFamily.LAYOUT;
      case ASSET_IMAGE, ATTACHMENT, HTML_EMBED, DIAGRAM -> CapabilityFamily.MEDIA;
      default -> CapabilityFamily.TEXT;
    };
  }

  private static String children(EditorNodeType type) {
    return switch (type) {
      case DOC -> "BlockNode[]；原生全文预算与块身份唯一。";
      case PARAGRAPH, HEADING, DETAILS_SUMMARY -> "InlineNode[]；code mark不可与其他样式共存。";
      case CODE_BLOCK -> "仅无marks的text[]，代码不执行；Mermaid需作品准备。";
      case TABLE -> "tableRow[]，1..100行/列，跨度矩形覆盖且无重叠/缺格，colwidth各列一致。";
      case TABLE_ROW -> "tableCell/tableHeader[]；可空但必须被上行跨度完整覆盖。";
      case TABLE_CELL, TABLE_HEADER -> "非空BlockNode[]，保留嵌套原生结构。";
      case BULLET_LIST, ORDERED_LIST -> "非空listItem[]";
      case TASK_LIST -> "非空taskItem[]";
      case LIST_ITEM, TASK_ITEM -> "非空BlockNode[]且首块为paragraph";
      case DETAILS -> "恰好detailsSummary+detailsContent";
      case COLUMNS -> "2或3个column，比例每项15..85且总和100，不嵌套分栏";
      case COLUMN, CALLOUT, BLOCKQUOTE, DETAILS_CONTENT -> "非空BlockNode[]";
      default -> "叶节点；资源示例ID仅说明形状，必须替换为本人真实资源或就绪artifact。";
    };
  }

  private static EditorNode p() {
    return new ParagraphNode("example-paragraph", List.of(new TextNode("示例正文", null)));
  }

  private static EditorNode n(
      EditorNodeType type, Map<String, Object> attributes, List<EditorNode> content) {
    Map<String, Object> copy = new LinkedHashMap<>(attributes);
    if (!Set.of(
            EditorNodeType.DOC,
            EditorNodeType.TEXT,
            EditorNodeType.HARD_BREAK,
            EditorNodeType.INTERNAL_LINK)
        .contains(type)) {
      copy.put(TiptapAttributes.BLOCK_ID, "example-" + type.getCode());
    }
    return TiptapNodes.node(type, copy.isEmpty() ? null : copy, null, content, null);
  }

  private static EditorNode example(EditorNodeType type) {
    return switch (type) {
      case DOC -> new DocNode(List.of(p()));
      case TEXT -> new TextNode("文字", null);
      case HARD_BREAK -> n(type, Map.of(), null);
      case INTERNAL_LINK ->
          n(
              type,
              Map.of(
                  TiptapAttributes.TARGET_DOCUMENT_ID,
                  EXAMPLE_TARGET_DOCUMENT_ID,
                  TiptapAttributes.LABEL,
                  "本人文章"),
              null);
      case PARAGRAPH -> p();
      case HEADING -> n(type, Map.of(TiptapAttributes.LEVEL, 2), List.of(new TextNode("标题", null)));
      case CODE_BLOCK ->
          n(
              type,
              Map.of(TiptapAttributes.LANGUAGE, "java"),
              List.of(new TextNode("int x = 1;", null)));
      case HORIZONTAL_RULE -> n(type, Map.of(), null);
      case BULLET_LIST -> n(type, Map.of(), List.of(example(EditorNodeType.LIST_ITEM)));
      case ORDERED_LIST ->
          n(type, Map.of(TiptapAttributes.START, 1), List.of(example(EditorNodeType.LIST_ITEM)));
      case TASK_LIST -> n(type, Map.of(), List.of(example(EditorNodeType.TASK_ITEM)));
      case TASK_ITEM -> n(type, Map.of(TiptapAttributes.CHECKED, false), List.of(p()));
      case CALLOUT -> n(type, Map.of(TiptapAttributes.KIND, "note"), List.of(p()));
      case DETAILS_SUMMARY -> n(type, Map.of(), List.of(new TextNode("折叠标题", null)));
      case DETAILS ->
          n(
              type,
              Map.of(),
              List.of(
                  example(EditorNodeType.DETAILS_SUMMARY),
                  example(EditorNodeType.DETAILS_CONTENT)));
      case COLUMNS ->
          n(
              type,
              Map.of(TiptapAttributes.RATIOS, List.of(50, 50)),
              List.of(
                  n(EditorNodeType.COLUMN, Map.of(), List.of(p())),
                  TiptapNodes.node(
                      EditorNodeType.COLUMN,
                      Map.of(TiptapAttributes.BLOCK_ID, "example-column-2"),
                      null,
                      List.of(new ParagraphNode("example-paragraph-2", List.of())),
                      null)));
      case TABLE -> n(type, Map.of(), List.of(example(EditorNodeType.TABLE_ROW)));
      case TABLE_ROW -> n(type, Map.of(), List.of(example(EditorNodeType.TABLE_CELL)));
      case ASSET_IMAGE, ATTACHMENT ->
          n(
              type,
              Map.of(
                  TiptapAttributes.ASSET_ID,
                  EXAMPLE_ASSET_ID,
                  TiptapAttributes.FILENAME,
                  type == EditorNodeType.ASSET_IMAGE ? "image.png" : "note.txt",
                  TiptapAttributes.MIME_TYPE,
                  type == EditorNodeType.ASSET_IMAGE
                      ? EditorMediaTypes.PNG_MIME_TYPE
                      : EditorMediaTypes.PLAIN_TEXT_MIME_TYPE,
                  TiptapAttributes.SIZE,
                  1),
              null);
      case HTML_EMBED ->
          n(
              type,
              Map.of(
                  TiptapAttributes.ASSET_ID,
                  EXAMPLE_ASSET_ID,
                  TiptapAttributes.FILENAME,
                  "demo.html",
                  TiptapAttributes.MIME_TYPE,
                  EditorMediaTypes.HTML_MIME_TYPE,
                  TiptapAttributes.SIZE,
                  1,
                  TiptapAttributes.TITLE,
                  "HTML作品",
                  TiptapAttributes.HEIGHT,
                  420,
                  TiptapAttributes.EXTERNAL_RESOURCES,
                  false),
              null);
      case DIAGRAM ->
          n(
              type,
              Map.of(
                  TiptapAttributes.SOURCE_ASSET_ID,
                  EXAMPLE_ASSET_ID,
                  TiptapAttributes.PREVIEW_ASSET_ID,
                  EXAMPLE_PREVIEW_ASSET_ID,
                  TiptapAttributes.TITLE,
                  "整图"),
              null);
      default -> n(type, Map.of(), List.of(p()));
    };
  }
}
