package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.knowledge.api.content.TiptapNodes;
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
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_BLOCK_ID = "blockId";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_KIND = "kind";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_LEVEL = "level";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_VARIANT = "variant";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_RATIOS = "ratios";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_COLUMNS = "columns";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_START = "start";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_BLOCK_IDS = "/blockIds";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_TASK_LIST = "taskList";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_BLOCK_ID = "/blockId";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_COLUMNS_CONTENT_MAPPING_REQUIRED =
      "COLUMNS_CONTENT_MAPPING_REQUIRED";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_COLUMNS = "/columns";

  /**
   * 本操作的确定性新身份分配。
   */
  private final Supplier<String> ids;

  public List<ContentEditOperation> compile(
      EditorNode root, Map<String, Object> input, List<MarkdownWarning> warnings) {
    return switch (text(input, "type")) {
      case "convert_block" ->
          List.of(convert(locate(root, text(input, KEY_BLOCK_ID)).node(), input));
      case "wrap_blocks" -> wrap(root, input);
      case "unwrap_block" -> unwrap(root, input, warnings);
      case "edit_columns" -> columns(root, input);
      case "edit_list" -> new ListEdits(ids).compile(root, input, warnings);
      default -> throw error("UNSUPPORTED_OPERATION", "/type", "未知结构操作。");
    };
  }

  private ContentEditOperation convert(EditorNode old, Map<String, Object> input) {
    fields(input, KEY_BLOCK_ID, KEY_KIND, KEY_LEVEL);
    String kind = text(input, KEY_KIND);
    if (!Set.of(EditorNodeType.PARAGRAPH, EditorNodeType.HEADING).contains(old.type())
        || !Set.of("paragraph", "heading").contains(kind))
      throw error("BLOCK_CONVERSION_INVALID", "/kind", "只在段落和标题间转换，其他结构使用包装操作。");
    var attrs = attrs(old);
    attrs.remove(KEY_LEVEL);
    if (kind.equals("heading")) attrs.put(KEY_LEVEL, integer(input, KEY_LEVEL, 2, 1, 6));
    return new ContentEditOperation.Replace(
        old.blockId(), TiptapNodes.node(kind, attrs, null, old.content(), old.marks()));
  }

  private List<ContentEditOperation> wrap(EditorNode root, Map<String, Object> input) {
    fields(input, "blockIds", KEY_KIND, "summary", KEY_VARIANT, KEY_RATIOS, KEY_COLUMNS, KEY_START);
    var selected = ids(input, "blockIds");
    var first = locate(root, selected.getFirst());
    List<EditorNode> siblings = first.parent().children();
    int start = first.index();
    if (start + selected.size() > siblings.size())
      throw error("BLOCK_SELECTION_INVALID", KEY_PATH_BLOCK_IDS, "包装只接受同父块的连续顺序选择。");
    List<EditorNode> blocks = siblings.subList(start, start + selected.size());
    if (!blocks.stream().map(EditorNode::blockId).toList().equals(selected))
      throw error("BLOCK_SELECTION_INVALID", KEY_PATH_BLOCK_IDS, "包装只接受同父块的连续顺序选择。");
    String kind = text(input, KEY_KIND);
    Map<String, Object> attributes = new LinkedHashMap<>();
    List<EditorNode> content = blocks;
    switch (kind) {
      case "blockquote" -> {}
      case "callout" ->
          attributes.put(
              KEY_KIND, optional(input, KEY_VARIANT) == null ? "note" : text(input, KEY_VARIANT));
      case "details" ->
          content =
              List.of(
                  node(
                      "detailsSummary",
                      Map.of(),
                      List.of(new TextNode(text(input, "summary"), null))),
                  node("detailsContent", Map.of(), blocks));
      case KEY_COLUMNS -> content = partition(blocks, input, List.of());
      case "bulletList", "orderedList", KEY_TASK_LIST -> {
        List<EditorNode> items = new ArrayList<>();
        for (EditorNode block : blocks) {
          if (!(block instanceof ParagraphNode))
            throw error("LIST_CONTENT_INVALID", KEY_PATH_BLOCK_IDS, "包装列表需要选择段落；复杂内容请使用原生计划明确结构。");
          items.add(
              node(
                  kind.equals(KEY_TASK_LIST) ? "taskItem" : "listItem",
                  kind.equals(KEY_TASK_LIST) ? Map.of("checked", false) : Map.of(),
                  List.of(block)));
        }
        content = items;
        if (kind.equals("orderedList"))
          attributes.put(KEY_START, integer(input, KEY_START, 1, 1, Integer.MAX_VALUE));
      }
      default -> throw error("UNSUPPORTED_WRAPPER", "/kind", "支持引用、提示、折叠、分栏与三类列表包装。");
    }
    if (kind.equals(KEY_COLUMNS)) attributes.put(KEY_RATIOS, ratios(input, content.size()));
    EditorNode wrapper = node(kind, attributes, content);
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
    fields(input, KEY_BLOCK_ID);
    Located found = locate(root, text(input, KEY_BLOCK_ID));
    EditorNode wrapper = found.node();
    List<EditorNode> blocks = new ArrayList<>();
    switch (wrapper.type()) {
      case BLOCKQUOTE, CALLOUT -> blocks.addAll(wrapper.children());
      case DETAILS -> {
        var summary = wrapper.children().getFirst();
        blocks.add(
            TiptapNodes.node(
                "paragraph",
                TiptapNodes.attributes(summary),
                null,
                summary.content(),
                summary.marks()));
        blocks.addAll(wrapper.children().getLast().children());
      }
      case COLUMNS -> wrapper.children().forEach(column -> blocks.addAll(column.children()));
      case BULLET_LIST, ORDERED_LIST, TASK_LIST -> {
        wrapper.children().forEach(item -> blocks.addAll(item.children()));
        if (wrapper.type() == EditorNodeType.TASK_LIST)
          warnings.add(
              new MarkdownWarning("TASK_CHECKED_STATE_REMOVED", "列表展开为普通块，勾选状态不再存在，原正文全部保留。"));
      }
      default -> throw error("UNSUPPORTED_WRAPPER", KEY_PATH_BLOCK_ID, "该块不是可解除的包装结构。");
    }
    List<EditorNode> siblings = found.parent().children();
    String after =
        found.index() + 1 < siblings.size() ? siblings.get(found.index() + 1).blockId() : null;
    return List.of(
        new ContentEditOperation.Delete(List.of(wrapper.blockId())),
        new ContentEditOperation.Insert(found.parent().blockId(), after, blocks, null));
  }

  private List<ContentEditOperation> columns(EditorNode root, Map<String, Object> input) {
    fields(input, KEY_BLOCK_ID, "action", KEY_RATIOS, KEY_COLUMNS);
    EditorNode old = locate(root, text(input, KEY_BLOCK_ID)).node();
    if (old.type() != EditorNodeType.COLUMNS)
      throw error("COLUMN_TARGET_INVALID", KEY_PATH_BLOCK_ID, "目标必须是分栏块。");
    String action = text(input, "action");
    var attributes = attrs(old);
    List<EditorNode> content = old.children();
    if (action.equals("repartition")) {
      var blocks = old.children().stream().flatMap(c -> c.children().stream()).toList();
      content = partition(blocks, input, old.children());
    } else if (!action.equals("set_ratios"))
      throw error("UNSUPPORTED_ACTION", "/action", "分栏支持set_ratios/repartition，解除使用unwrap_block。");
    attributes.put(KEY_RATIOS, ratios(input, content.size()));
    return List.of(
        new ContentEditOperation.Replace(
            old.blockId(), TiptapNodes.node(old.type(), attributes, null, content, old.marks())));
  }

  private List<EditorNode> partition(
      List<EditorNode> blocks, Map<String, Object> input, List<EditorNode> oldColumns) {
    if (!input.containsKey(KEY_COLUMNS))
      throw error(
          KEY_COLUMNS_CONTENT_MAPPING_REQUIRED, KEY_PATH_COLUMNS, "必须给出所有原块在新列中的完整去向，不能隐式丢弃内容。");
    var mapping = list(input, KEY_COLUMNS);
    if (mapping.size() < 2 || mapping.size() > 3)
      throw error("COLUMN_COUNT_INVALID", KEY_PATH_COLUMNS, "分栏只能是2或3列。");
    Map<String, EditorNode> byId = new LinkedHashMap<>();
    blocks.forEach(b -> byId.put(b.blockId(), b));
    Set<String> seen = new HashSet<>();
    List<EditorNode> result = new ArrayList<>();
    for (int i = 0; i < mapping.size(); i++) {
      List<String> selected = ids(Map.of("ids", mapping.get(i)), "ids");
      List<EditorNode> content = new ArrayList<>();
      for (String id : selected) {
        if (!byId.containsKey(id) || !seen.add(id))
          throw error(KEY_COLUMNS_CONTENT_MAPPING_REQUIRED, KEY_PATH_COLUMNS, "每个原块必须且只能指定一次去向。");
        content.add(byId.get(id));
      }
      var attrs = new LinkedHashMap<String, Object>();
      attrs.put(KEY_BLOCK_ID, i < oldColumns.size() ? oldColumns.get(i).blockId() : ids.get());
      result.add(TiptapNodes.node("column", attrs, null, content, null));
    }
    if (!seen.equals(byId.keySet()))
      throw error(KEY_COLUMNS_CONTENT_MAPPING_REQUIRED, KEY_PATH_COLUMNS, "缺少原块的去向；禁止通过减少列数删除正文。");
    return result;
  }

  private static Object ratios(Map<String, Object> input, int count) {
    if (!input.containsKey(KEY_RATIOS)) return count == 2 ? List.of(50, 50) : List.of(34, 33, 33);
    if (list(input, KEY_RATIOS).size() != count)
      throw error("COLUMN_RATIOS_COUNT_INVALID", "/ratios", "比例数必须与列数相同。");
    return input.get(KEY_RATIOS);
  }

  private EditorNode node(String kind, Map<String, Object> attrs, List<EditorNode> content) {
    var copy = new LinkedHashMap<>(attrs);
    copy.put(KEY_BLOCK_ID, ids.get());
    return TiptapNodes.node(kind, copy, null, content, null);
  }

  static Map<String, Object> attrs(EditorNode node) {
    var attrs = TiptapNodes.attributes(node);
    return new LinkedHashMap<>(attrs == null ? Map.of() : attrs);
  }

  static Located locate(EditorNode root, String id) {
    for (int i = 0; i < root.children().size(); i++) {
      var child = root.children().get(i);
      if (Objects.equals(id, child.blockId())) return new Located(child, root, i);
      try {
        return locate(child, id);
      } catch (Problem missing) {
        if (!missing.issue().code().equals("BLOCK_NOT_FOUND")) throw missing;
      }
    }
    throw error("BLOCK_NOT_FOUND", KEY_PATH_BLOCK_ID, "当前修订没有该块，请重读定位。");
  }

  /**
   * @param node 已读的实际节点
   * @param parent 实际直接父块
   * @param index 在直接父块内的序号
   */
  record Located(EditorNode node, EditorNode parent, int index) {}
}
