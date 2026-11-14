package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.DraftIssueCode;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import java.util.*;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;

/**
 * 组合结构编译为原生操作，原块身份与内容始终保留。
 */
@RequiredArgsConstructor
public final class StructureEdits {
  /**
   * 连续块身份列表字段名。
   */
  private static final String BLOCK_IDS_FIELD = "blockIds";

  /**
   * 目标结构种类字段名。
   */
  private static final String KIND_FIELD = "kind";

  /**
   * 提示框变体字段名。
   */
  private static final String VARIANT_FIELD = "variant";

  /**
   * 折叠标题摘要文本字段名。
   */
  private static final String SUMMARY_FIELD = "summary";

  /**
   * 分栏语义动作字段名。
   */
  private static final String ACTION_FIELD = "action";

  /**
   * 分栏重划列归并子列表字段名。
   */
  private static final String COLUMNS_FIELD = "columns";

  /**
   * 单列归并块身份子字段名。
   */
  private static final String IDS_FIELD = "ids";

  /**
   * 提示框默认变体编码。
   */
  private static final String DEFAULT_CALLOUT_VARIANT = "note";

  /**
   * 操作类型字段诊断路径。
   */
  private static final String TYPE_PATH = "/type";

  /**
   * 块身份字段诊断路径。
   */
  private static final String BLOCK_ID_PATH = "/blockId";

  /**
   * 连续块选择列表字段诊断路径。
   */
  private static final String BLOCK_IDS_PATH = "/blockIds";

  /**
   * 目标种类字段诊断路径。
   */
  private static final String KIND_PATH = "/kind";

  /**
   * 动作字段诊断路径。
   */
  private static final String ACTION_PATH = "/action";

  /**
   * 分栏归并映射字段诊断路径。
   */
  private static final String COLUMNS_PATH = "/columns";

  /**
   * 分栏宽度比例字段诊断路径。
   */
  private static final String RATIOS_PATH = "/ratios";

  /**
   * 任务列表展开为普通块时的告警说明。
   */
  private static final String UNWRAP_TASK_WARNING_DESC = "列表展开为普通块，勾选状态不再存在，原正文全部保留。";

  /**
   * 本操作的确定性新身份分配。
   */
  private final Supplier<String> ids;

  public List<ContentEditOperation> compile(
      EditorNode root, Map<String, Object> input, List<MarkdownWarning> warnings) {
    SemanticOperationType type =
        SemanticOperationType.findByCode(text(input, TiptapWireKeys.TYPE))
            .orElseThrow(() -> error(DraftIssueCode.UNSUPPORTED_OPERATION, TYPE_PATH, "未知结构操作。"));
    return switch (type) {
      case CONVERT_BLOCK ->
          List.of(convert(locate(root, text(input, TiptapAttributes.BLOCK_ID)).node(), input));
      case WRAP_BLOCKS -> wrap(root, input);
      case UNWRAP_BLOCK -> unwrap(root, input, warnings);
      case EDIT_COLUMNS -> columns(root, input);
      case EDIT_LIST -> new ListEdits(ids).compile(root, input, warnings);
      case FORMAT_TEXT, EDIT_TABLE ->
          throw error(DraftIssueCode.UNSUPPORTED_OPERATION, TYPE_PATH, "未知结构操作。");
    };
  }

  private ContentEditOperation convert(EditorNode old, Map<String, Object> input) {
    fields(input, TiptapAttributes.BLOCK_ID, KIND_FIELD, TiptapAttributes.LEVEL);
    EditorNodeType targetType = EditorNodeType.findByCode(text(input, KIND_FIELD)).orElse(null);
    if (!Set.of(EditorNodeType.PARAGRAPH, EditorNodeType.HEADING).contains(old.type())
        || (targetType != EditorNodeType.PARAGRAPH && targetType != EditorNodeType.HEADING)) {
      throw error(DraftIssueCode.BLOCK_CONVERSION_INVALID, KIND_PATH, "只在段落和标题间转换，其他结构使用包装操作。");
    }
    Map<String, Object> attrs = attrs(old);
    attrs.remove(TiptapAttributes.LEVEL);
    if (targetType == EditorNodeType.HEADING) {
      attrs.put(TiptapAttributes.LEVEL, integer(input, TiptapAttributes.LEVEL, 2, 1, 6));
    }
    return new ContentEditOperation.Replace(
        old.blockId(), TiptapNodes.node(targetType, attrs, null, old.content(), old.marks()));
  }

  private List<ContentEditOperation> wrap(EditorNode root, Map<String, Object> input) {
    fields(
        input,
        BLOCK_IDS_FIELD,
        KIND_FIELD,
        SUMMARY_FIELD,
        VARIANT_FIELD,
        TiptapAttributes.RATIOS,
        COLUMNS_FIELD,
        TiptapAttributes.START);
    List<String> selected = ids(input, BLOCK_IDS_FIELD);
    Located first = locate(root, selected.getFirst());
    List<EditorNode> siblings = first.parent().children();
    int start = first.index();
    if (start + selected.size() > siblings.size()) {
      throw error(DraftIssueCode.BLOCK_SELECTION_INVALID, BLOCK_IDS_PATH, "包装只接受同父块的连续顺序选择。");
    }
    List<EditorNode> blocks = siblings.subList(start, start + selected.size());
    if (!blocks.stream().map(EditorNode::blockId).toList().equals(selected)) {
      throw error(DraftIssueCode.BLOCK_SELECTION_INVALID, BLOCK_IDS_PATH, "包装只接受同父块的连续顺序选择。");
    }
    EditorNodeType wrapperType =
        EditorNodeType.findByCode(text(input, KIND_FIELD))
            .orElseThrow(
                () ->
                    error(DraftIssueCode.UNSUPPORTED_WRAPPER, KIND_PATH, "支持引用、提示、折叠、分栏与三类列表包装。"));
    Map<String, Object> attributes = new LinkedHashMap<>();
    List<EditorNode> content = blocks;
    switch (wrapperType) {
      case BLOCKQUOTE -> {}
      case CALLOUT ->
          attributes.put(
              TiptapAttributes.KIND,
              optional(input, VARIANT_FIELD) == null
                  ? DEFAULT_CALLOUT_VARIANT
                  : text(input, VARIANT_FIELD));
      case DETAILS ->
          content =
              List.of(
                  node(
                      EditorNodeType.DETAILS_SUMMARY,
                      Map.of(),
                      List.of(new TextNode(text(input, SUMMARY_FIELD), null))),
                  node(EditorNodeType.DETAILS_CONTENT, Map.of(), blocks));
      case COLUMNS -> content = partition(blocks, input, List.of());
      case BULLET_LIST, ORDERED_LIST, TASK_LIST -> {
        List<EditorNode> items = new ArrayList<>();
        for (EditorNode block : blocks) {
          if (!(block instanceof ParagraphNode)) {
            throw error(
                DraftIssueCode.LIST_CONTENT_INVALID, BLOCK_IDS_PATH, "包装列表需要选择段落；复杂内容请使用原生计划明确结构。");
          }
          boolean taskList = wrapperType == EditorNodeType.TASK_LIST;
          items.add(
              node(
                  taskList ? EditorNodeType.TASK_ITEM : EditorNodeType.LIST_ITEM,
                  taskList ? Map.of(TiptapAttributes.CHECKED, false) : Map.of(),
                  List.of(block)));
        }
        content = items;
        if (wrapperType == EditorNodeType.ORDERED_LIST) {
          attributes.put(
              TiptapAttributes.START,
              integer(input, TiptapAttributes.START, 1, 1, Integer.MAX_VALUE));
        }
      }
      default ->
          throw error(DraftIssueCode.UNSUPPORTED_WRAPPER, KIND_PATH, "支持引用、提示、折叠、分栏与三类列表包装。");
    }
    if (wrapperType == EditorNodeType.COLUMNS) {
      attributes.put(TiptapAttributes.RATIOS, ratios(input, content.size()));
    }
    EditorNode wrapper = node(wrapperType, attributes, content);
    String after =
        start + selected.size() < siblings.size()
            ? siblings.get(start + selected.size()).blockId()
            : null;
    return List.of(
        new ContentEditOperation.Delete(selected),
        new ContentEditOperation.Insert(first.parent().blockId(), after, List.of(wrapper), null));
  }

  private List<ContentEditOperation> unwrap(
      EditorNode root, Map<String, Object> input, List<MarkdownWarning> warnings) {
    fields(input, TiptapAttributes.BLOCK_ID);
    Located found = locate(root, text(input, TiptapAttributes.BLOCK_ID));
    EditorNode wrapper = found.node();
    List<EditorNode> blocks = new ArrayList<>();
    switch (wrapper.type()) {
      case BLOCKQUOTE, CALLOUT -> blocks.addAll(wrapper.children());
      case DETAILS -> {
        EditorNode summary = wrapper.children().getFirst();
        blocks.add(
            TiptapNodes.node(
                EditorNodeType.PARAGRAPH,
                TiptapNodes.attributes(summary),
                null,
                summary.content(),
                summary.marks()));
        blocks.addAll(wrapper.children().getLast().children());
      }
      case COLUMNS -> wrapper.children().forEach(column -> blocks.addAll(column.children()));
      case BULLET_LIST, ORDERED_LIST, TASK_LIST -> {
        wrapper.children().forEach(item -> blocks.addAll(item.children()));
        if (wrapper.type() == EditorNodeType.TASK_LIST) {
          warnings.add(
              MarkdownWarningCode.TASK_CHECKED_STATE_REMOVED.toWarning(UNWRAP_TASK_WARNING_DESC));
        }
      }
      default -> throw error(DraftIssueCode.UNSUPPORTED_WRAPPER, BLOCK_ID_PATH, "该块不是可解除的包装结构。");
    }
    List<EditorNode> siblings = found.parent().children();
    String after =
        found.index() + 1 < siblings.size() ? siblings.get(found.index() + 1).blockId() : null;
    return List.of(
        new ContentEditOperation.Delete(List.of(wrapper.blockId())),
        new ContentEditOperation.Insert(found.parent().blockId(), after, blocks, null));
  }

  private List<ContentEditOperation> columns(EditorNode root, Map<String, Object> input) {
    fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, TiptapAttributes.RATIOS, COLUMNS_FIELD);
    EditorNode old = locate(root, text(input, TiptapAttributes.BLOCK_ID)).node();
    if (old.type() != EditorNodeType.COLUMNS) {
      throw error(DraftIssueCode.COLUMN_TARGET_INVALID, BLOCK_ID_PATH, "目标必须是分栏块。");
    }
    ColumnsEditAction action =
        ColumnsEditAction.findByCode(text(input, ACTION_FIELD))
            .orElseThrow(
                () ->
                    error(
                        DraftIssueCode.UNSUPPORTED_ACTION,
                        ACTION_PATH,
                        "分栏支持set_ratios/repartition，解除使用unwrap_block。"));
    Map<String, Object> attributes = attrs(old);
    List<EditorNode> content = old.children();
    if (action == ColumnsEditAction.REPARTITION) {
      List<EditorNode> blocks =
          old.children().stream().flatMap(c -> c.children().stream()).toList();
      content = partition(blocks, input, old.children());
    }
    attributes.put(TiptapAttributes.RATIOS, ratios(input, content.size()));
    return List.of(
        new ContentEditOperation.Replace(
            old.blockId(), TiptapNodes.node(old.type(), attributes, null, content, old.marks())));
  }

  private List<EditorNode> partition(
      List<EditorNode> blocks, Map<String, Object> input, List<EditorNode> oldColumns) {
    if (!input.containsKey(COLUMNS_FIELD)) {
      throw error(
          DraftIssueCode.COLUMNS_CONTENT_MAPPING_REQUIRED,
          COLUMNS_PATH,
          "必须给出所有原块在新列中的完整去向，不能隐式丢弃内容。");
    }
    List<?> mapping = list(input, COLUMNS_FIELD);
    if (mapping.size() < 2 || mapping.size() > 3) {
      throw error(DraftIssueCode.COLUMN_COUNT_INVALID, COLUMNS_PATH, "分栏只能是2或3列。");
    }
    Map<String, EditorNode> byId = new LinkedHashMap<>();
    blocks.forEach(b -> byId.put(b.blockId(), b));
    Set<String> seen = new HashSet<>();
    List<EditorNode> result = new ArrayList<>();
    for (int i = 0; i < mapping.size(); i++) {
      List<String> selected = ids(Map.of(IDS_FIELD, mapping.get(i)), IDS_FIELD);
      List<EditorNode> content = new ArrayList<>();
      for (String id : selected) {
        if (!byId.containsKey(id) || !seen.add(id)) {
          throw error(
              DraftIssueCode.COLUMNS_CONTENT_MAPPING_REQUIRED, COLUMNS_PATH, "每个原块必须且只能指定一次去向。");
        }
        content.add(byId.get(id));
      }
      Map<String, Object> attrs = new LinkedHashMap<>();
      attrs.put(
          TiptapAttributes.BLOCK_ID,
          i < oldColumns.size() ? oldColumns.get(i).blockId() : ids.get());
      result.add(TiptapNodes.node(EditorNodeType.COLUMN, attrs, null, content, null));
    }
    if (!seen.equals(byId.keySet())) {
      throw error(
          DraftIssueCode.COLUMNS_CONTENT_MAPPING_REQUIRED, COLUMNS_PATH, "缺少原块的去向；禁止通过减少列数删除正文。");
    }
    return result;
  }

  private static Object ratios(Map<String, Object> input, int count) {
    if (!input.containsKey(TiptapAttributes.RATIOS)) {
      return count == 2 ? List.of(50, 50) : List.of(34, 33, 33);
    }
    if (list(input, TiptapAttributes.RATIOS).size() != count) {
      throw error(DraftIssueCode.COLUMN_RATIOS_COUNT_INVALID, RATIOS_PATH, "比例数必须与列数相同。");
    }
    return input.get(TiptapAttributes.RATIOS);
  }

  private EditorNode node(
      EditorNodeType kind, Map<String, Object> attrs, List<EditorNode> content) {
    Map<String, Object> copy = new LinkedHashMap<>(attrs);
    copy.put(TiptapAttributes.BLOCK_ID, ids.get());
    return TiptapNodes.node(kind, copy, null, content, null);
  }

  static Map<String, Object> attrs(EditorNode node) {
    Map<String, Object> attrs = TiptapNodes.attributes(node);
    return new LinkedHashMap<>(attrs == null ? Map.of() : attrs);
  }

  static Located locate(EditorNode root, String id) {
    for (int i = 0; i < root.children().size(); i++) {
      EditorNode child = root.children().get(i);
      if (Objects.equals(id, child.blockId())) {
        return new Located(child, root, i);
      }
      try {
        return locate(child, id);
      } catch (Problem missing) {
        if (!DraftIssueCode.BLOCK_NOT_FOUND.getCode().equals(missing.issue().code())) {
          throw missing;
        }
      }
    }
    throw error(DraftIssueCode.BLOCK_NOT_FOUND, BLOCK_ID_PATH, "当前修订没有该块，请重读定位。");
  }

  /**
   * @param node 已读的实际节点
   * @param parent 实际直接父块
   * @param index 在直接父块内的序号
   */
  record Located(EditorNode node, EditorNode parent, int index) {}
}
