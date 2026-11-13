package com.donts.backend.knowledge.application.contentdraft;

import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.content.TiptapNodes;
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
   * 能力协议字段。
   */
  private static final String META_ATTRIBUTES = "attributes";

  /**
   * 能力协议字段。
   */
  private static final String META_TITLE = "title";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_TEXT = "text";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_FIELDS = "fields";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_BLOCK_ID = "blockId";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_RULE = "rule";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_KIND = "kind";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_COLUMNS = "columns";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_RATIOS = "ratios";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_START = "start";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_ACTIONS = "actions";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String KEY_ACTION = "action";

  /**
   * 能力目录的稳定字段或示例身份。
   */
  private static final String EXAMPLE_ASSET_ID = "22222222-2222-4222-8222-222222222222";

  private ContentCapabilities() {}

  public static List<Map<String, Object>> details(String family) {
    if (!Set.of("all", KEY_TEXT, "list", "table", "layout", "media").contains(family))
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    List<Map<String, Object>> result = new ArrayList<>();
    for (EditorNodeType type : EditorNodeType.values()) {
      String group = family(type);
      if (!family.equals("all") && !family.equals(group)) continue;
      EditorNode example = example(type);
      List<String> attributes;
      try {
        Class<?> attributeType = example.getClass().getMethod(META_ATTRIBUTES).getReturnType();
        attributes =
            Arrays.stream(attributeType.getRecordComponents())
                .map(RecordComponent::getName)
                .toList();
      } catch (ReflectiveOperationException failure) {
        throw new IllegalStateException("Native attribute contract missing", failure);
      }
      result.add(
          Map.of(
              "type",
              type.getCode(),
              "description",
              type.getDesc(),
              "family",
              group,
              META_ATTRIBUTES,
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
        "format_text",
        Map.of(
            KEY_FIELDS,
            List.of(KEY_BLOCK_ID, KEY_TEXT, "expectedOccurrences", "addMarks", "removeMarks"),
            KEY_RULE,
            "在连续文字组内精准命中；expectedOccurrences缺省1；保留外围marks，不跨原子节点。"),
        "convert_block",
        Map.of(
            KEY_FIELDS,
            List.of(KEY_BLOCK_ID, KEY_KIND, "level"),
            "kinds",
            List.of("paragraph", "heading")),
        "wrap_blocks",
        Map.of(
            KEY_FIELDS,
            List.of("blockIds", KEY_KIND, "summary", "variant", KEY_COLUMNS, KEY_RATIOS, KEY_START),
            "kinds",
            List.of(
                "blockquote",
                "callout",
                "details",
                KEY_COLUMNS,
                "bulletList",
                "orderedList",
                "taskList")),
        "unwrap_block",
        Map.of(KEY_FIELDS, List.of(KEY_BLOCK_ID), KEY_RULE, "保留全部原子树；折叠标题转为段落保留，分栏按列顺序展开。"),
        "edit_list",
        Map.of(
            KEY_ACTIONS,
            List.of(
                "convert",
                "insert_item",
                "delete_item",
                "indent_item",
                "outdent_item",
                "set_checked",
                "set_start"),
            KEY_FIELDS,
            List.of(
                KEY_BLOCK_ID,
                KEY_ACTION,
                KEY_KIND,
                KEY_START,
                "index",
                "itemId",
                KEY_TEXT,
                "checked")),
        "edit_columns",
        Map.of(
            KEY_ACTIONS,
            List.of("set_ratios", "repartition"),
            KEY_FIELDS,
            List.of(KEY_BLOCK_ID, KEY_ACTION, KEY_COLUMNS, KEY_RATIOS),
            KEY_RULE,
            "columns是块ID数组的数组，必须完整且恰好覆盖原直接子块；不允许隐式删除正文。"),
        "edit_table",
        Map.of(
            KEY_ACTIONS,
            List.of(
                "set_cell_content",
                "insert_row",
                "insert_column",
                "delete_row",
                "delete_column",
                "merge_cells",
                "split_cell",
                "set_header",
                "set_column_width",
                "set_cell_alignment"),
            KEY_FIELDS,
            List.of(
                KEY_BLOCK_ID,
                KEY_ACTION,
                "cellId",
                "cellIds",
                "content",
                "index",
                "row",
                "column",
                "rowCount",
                "columnCount",
                "header",
                "width",
                "align"),
            KEY_RULE,
            "索引从0开始；矩形不可截断已有跨度；每步根据当时网格；合并保留原生子块和身份。"));
  }

  public static List<Map<String, Object>> markDetails() {
    List<Map<String, Object>> result = new ArrayList<>();
    for (String type :
        List.of(
            "bold", "italic", "strike", "underline", "code", "link", "highlight", "textColor")) {
      Map<String, Object> detail = new LinkedHashMap<>();
      detail.put("type", type);
      Map<String, Object> attrs = Map.of();
      if (type.equals("highlight") || type.equals("textColor")) {
        var colors = EditorSchema.allowedColors(type).stream().sorted().toList();
        detail.put("colors", colors);
        attrs = Map.of("color", colors.getFirst());
        detail.put(META_ATTRIBUTES, List.of("color"));
      } else if (type.equals("link")) {
        attrs = Map.of("href", "https://example.org/");
        detail.put(META_ATTRIBUTES, List.of("href", "target", "rel", "class", META_TITLE));
        detail.put("rule", "沿原生安全href；标题/rel/class最多2048字，target仅原生四种值。");
      } else detail.put(META_ATTRIBUTES, List.of());
      detail.put("example", new EditorMark(type, attrs));
      result.add(Collections.unmodifiableMap(detail));
    }
    return List.copyOf(result);
  }

  private static String family(EditorNodeType type) {
    return switch (type) {
      case BULLET_LIST, ORDERED_LIST, TASK_LIST, LIST_ITEM, TASK_ITEM -> "list";
      case TABLE, TABLE_ROW, TABLE_CELL, TABLE_HEADER -> "table";
      case CALLOUT,
          DETAILS,
          DETAILS_SUMMARY,
          DETAILS_CONTENT,
          COLUMN,
          COLUMNS,
          BLOCKQUOTE,
          HORIZONTAL_RULE ->
          "layout";
      case ASSET_IMAGE, ATTACHMENT, HTML_EMBED, DIAGRAM -> "media";
      default -> KEY_TEXT;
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
        .contains(type)) copy.put(KEY_BLOCK_ID, "example-" + type.getCode());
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
              Map.of("targetDocumentId", "11111111-1111-4111-8111-111111111111", "label", "本人文章"),
              null);
      case PARAGRAPH -> p();
      case HEADING -> n(type, Map.of("level", 2), List.of(new TextNode("标题", null)));
      case CODE_BLOCK ->
          n(type, Map.of("language", "java"), List.of(new TextNode("int x = 1;", null)));
      case HORIZONTAL_RULE -> n(type, Map.of(), null);
      case BULLET_LIST -> n(type, Map.of(), List.of(example(EditorNodeType.LIST_ITEM)));
      case ORDERED_LIST ->
          n(type, Map.of(KEY_START, 1), List.of(example(EditorNodeType.LIST_ITEM)));
      case TASK_LIST -> n(type, Map.of(), List.of(example(EditorNodeType.TASK_ITEM)));
      case TASK_ITEM -> n(type, Map.of("checked", false), List.of(p()));
      case CALLOUT -> n(type, Map.of(KEY_KIND, "note"), List.of(p()));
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
              Map.of(KEY_RATIOS, List.of(50, 50)),
              List.of(
                  n(EditorNodeType.COLUMN, Map.of(), List.of(p())),
                  TiptapNodes.node(
                      "column",
                      Map.of(KEY_BLOCK_ID, "example-column-2"),
                      null,
                      List.of(new ParagraphNode("example-paragraph-2", List.of())),
                      null)));
      case TABLE -> n(type, Map.of(), List.of(example(EditorNodeType.TABLE_ROW)));
      case TABLE_ROW -> n(type, Map.of(), List.of(example(EditorNodeType.TABLE_CELL)));
      case ASSET_IMAGE, ATTACHMENT ->
          n(
              type,
              Map.of(
                  "assetId",
                  EXAMPLE_ASSET_ID,
                  "filename",
                  type == EditorNodeType.ASSET_IMAGE ? "image.png" : "note.txt",
                  "mimeType",
                  type == EditorNodeType.ASSET_IMAGE ? "image/png" : "text/plain",
                  "size",
                  1),
              null);
      case HTML_EMBED ->
          n(
              type,
              Map.of(
                  "assetId",
                  EXAMPLE_ASSET_ID,
                  "filename",
                  "demo.html",
                  "mimeType",
                  "text/html",
                  "size",
                  1,
                  META_TITLE,
                  "HTML作品",
                  "height",
                  420,
                  "externalResources",
                  false),
              null);
      case DIAGRAM ->
          n(
              type,
              Map.of(
                  "sourceAssetId",
                  EXAMPLE_ASSET_ID,
                  "previewAssetId",
                  "33333333-3333-4333-8333-333333333333",
                  META_TITLE,
                  "整图"),
              null);
      default -> n(type, Map.of(), List.of(p()));
    };
  }
}
