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
 * 列表类型、项目与层级操作；已有项目、段落和嵌套子树不重建身份。
 */
@RequiredArgsConstructor
final class ListEdits {
  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_BLOCK_ID = "blockId";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_BLOCK_ID = "/blockId";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_ACTION = "action";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_START = "start";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_TASK_LIST = "taskList";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_LIST_KIND_INVALID = "LIST_KIND_INVALID";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_TYPE = "type";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_CHECKED = "checked";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_ACTION = "/action";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_ITEM_ID = "itemId";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_ITEM_ID = "/itemId";

  /**
   * 稳定新身份。
   */
  private final Supplier<String> ids;

  List<ContentEditOperation> compile(
      EditorNode root, Map<String, Object> input, List<MarkdownWarning> warnings) {
    EditorNode list = StructureEdits.locate(root, text(input, KEY_BLOCK_ID)).node();
    if (!Set.of(EditorNodeType.BULLET_LIST, EditorNodeType.ORDERED_LIST, EditorNodeType.TASK_LIST)
        .contains(list.type())) throw error("LIST_TARGET_INVALID", KEY_PATH_BLOCK_ID, "目标必须是已读列表。");
    String action = text(input, KEY_ACTION);
    EditorNode result;
    switch (action) {
      case "convert" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, "kind", KEY_START);
        String kind = text(input, "kind");
        if (!Set.of("bulletList", "orderedList", KEY_TASK_LIST).contains(kind))
          throw error(KEY_LIST_KIND_INVALID, "/kind", "仅支持三种原生列表。");
        Map<String, Object> attrs = new LinkedHashMap<>();
        attrs.put(KEY_BLOCK_ID, list.blockId());
        if (kind.equals("orderedList")) {
          int existingStart =
              list.type() == EditorNodeType.ORDERED_LIST
                      && TiptapNodes.attributes(list).get(KEY_START) instanceof Number n
                  ? n.intValue()
                  : 1;
          attrs.put(KEY_START, integer(input, KEY_START, existingStart, 1, 999999999));
          if (list.type() == EditorNodeType.ORDERED_LIST
              && TiptapNodes.attributes(list).containsKey(KEY_TYPE))
            attrs.put(KEY_TYPE, TiptapNodes.attributes(list).get(KEY_TYPE));
        }
        var items = new ArrayList<EditorNode>();
        for (EditorNode item : list.children()) {
          var itemAttrs = new LinkedHashMap<String, Object>();
          itemAttrs.put(KEY_BLOCK_ID, item.blockId());
          if (kind.equals(KEY_TASK_LIST))
            itemAttrs.put(
                KEY_CHECKED,
                list.type() == EditorNodeType.TASK_LIST
                    ? TiptapNodes.attributes(item).get(KEY_CHECKED)
                    : false);
          items.add(
              TiptapNodes.node(
                  kind.equals(KEY_TASK_LIST) ? "taskItem" : "listItem",
                  itemAttrs,
                  null,
                  item.content(),
                  item.marks()));
        }
        if (list.type() == EditorNodeType.TASK_LIST && !kind.equals(KEY_TASK_LIST))
          warnings.add(
              new MarkdownWarning("TASK_CHECKED_STATE_REMOVED", "任务列表转换后不再保存勾选状态，项目正文及身份保留。"));
        result = TiptapNodes.node(kind, attrs, null, items, list.marks());
      }
      case "set_start" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_START);
        if (list.type() != EditorNodeType.ORDERED_LIST)
          throw error(KEY_LIST_KIND_INVALID, KEY_PATH_ACTION, "仅有序列表具有起始编号。");
        var attrs = StructureEdits.attrs(list);
        attrs.put(KEY_START, integer(input, KEY_START, 1, 1, 999999999));
        result = TiptapNodes.node(list.type(), attrs, null, list.content(), list.marks());
      }
      case "set_checked" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_ITEM_ID, KEY_CHECKED);
        if (!input.containsKey(KEY_CHECKED))
          throw error("INVALID_ARGUMENT", "/checked", "必须明确提供要设置的布尔值。");
        if (list.type() != EditorNodeType.TASK_LIST)
          throw error(KEY_LIST_KIND_INVALID, KEY_PATH_ACTION, "仅任务列表具有勾选状态。");
        var items = new ArrayList<>(list.children());
        int index = itemIndex(list, text(input, KEY_ITEM_ID));
        var old = items.get(index);
        var attrs = StructureEdits.attrs(old);
        attrs.put(KEY_CHECKED, flag(input, KEY_CHECKED, false));
        items.set(index, TiptapNodes.node(old.type(), attrs, null, old.content(), old.marks()));
        result = withItems(list, items);
      }
      case "insert_item" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, "index", "text", KEY_CHECKED);
        int index = integer(input, "index", list.children().size(), 0, list.children().size());
        var paragraph =
            new ParagraphNode(ids.get(), List.of(new TextNode(text(input, "text"), null)));
        Map<String, Object> attrs = new LinkedHashMap<>();
        attrs.put(KEY_BLOCK_ID, ids.get());
        boolean task = list.type() == EditorNodeType.TASK_LIST;
        if (task) attrs.put(KEY_CHECKED, flag(input, KEY_CHECKED, false));
        else if (input.containsKey(KEY_CHECKED))
          throw error(KEY_LIST_KIND_INVALID, "/checked", "普通列表不能声明任务状态。");
        var item =
            TiptapNodes.node(task ? "taskItem" : "listItem", attrs, null, List.of(paragraph), null);
        var items = new ArrayList<>(list.children());
        items.add(index, item);
        result = withItems(list, items);
      }
      case "delete_item" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_ITEM_ID);
        var items = new ArrayList<>(list.children());
        items.remove(itemIndex(list, text(input, KEY_ITEM_ID)));
        if (items.isEmpty())
          throw error("LIST_EMPTY", KEY_PATH_ITEM_ID, "不能隐式删除整个列表；需要明确delete_blocks。");
        result = withItems(list, items);
      }
      case "indent_item" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_ITEM_ID);
        int index = itemIndex(list, text(input, KEY_ITEM_ID));
        if (index == 0) throw error("LIST_INDENT_INVALID", KEY_PATH_ITEM_ID, "第一个项目没有可缩进的前项。");
        var items = new ArrayList<>(list.children());
        var item = items.remove(index);
        var previous = items.get(index - 1);
        var content = new ArrayList<>(previous.children());
        if (!content.isEmpty() && content.getLast().type() == list.type()) {
          var nested = content.removeLast();
          var nestedItems = new ArrayList<>(nested.children());
          nestedItems.add(item);
          content.add(withItems(nested, nestedItems));
        } else {
          var attrs = StructureEdits.attrs(list);
          attrs.put(KEY_BLOCK_ID, ids.get());
          content.add(TiptapNodes.node(list.type(), attrs, null, List.of(item), null));
        }
        items.set(
            index - 1,
            TiptapNodes.node(
                previous.type(),
                TiptapNodes.attributes(previous),
                null,
                content,
                previous.marks()));
        result = withItems(list, items);
      }
      case "outdent_item" -> {
        return outdent(root, list, input);
      }
      default -> throw error("UNSUPPORTED_ACTION", KEY_PATH_ACTION, "不支持该列表操作。");
    }
    return List.of(new ContentEditOperation.Replace(list.blockId(), result));
  }

  private List<ContentEditOperation> outdent(
      EditorNode root, EditorNode list, Map<String, Object> input) {
    fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_ITEM_ID);
    var location = StructureEdits.locate(root, list.blockId());
    var parentItem = location.parent();
    if (parentItem.type() != EditorNodeType.LIST_ITEM
        && parentItem.type() != EditorNodeType.TASK_ITEM)
      throw error("LIST_OUTDENT_INVALID", KEY_PATH_BLOCK_ID, "只有嵌套列表中的项目可减少层级。");
    var outer = StructureEdits.locate(root, parentItem.blockId()).parent();
    if (outer.type() != list.type())
      throw error("LIST_OUTDENT_INVALID", KEY_PATH_BLOCK_ID, "跨列表类别减少层级需先显式转换类别。");
    int index = itemIndex(list, text(input, KEY_ITEM_ID));
    var moved = list.children().get(index);
    var before = new ArrayList<>(list.children().subList(0, index));
    var after = new ArrayList<>(list.children().subList(index + 1, list.children().size()));
    var movedContent = new ArrayList<>(moved.children());
    if (!after.isEmpty()) {
      var nestedAttrs = StructureEdits.attrs(list);
      if (!before.isEmpty()) nestedAttrs.put(KEY_BLOCK_ID, ids.get());
      if (list.type() == EditorNodeType.ORDERED_LIST) {
        int start = ((Number) nestedAttrs.getOrDefault(KEY_START, 1)).intValue();
        nestedAttrs.put(KEY_START, start + index + 1);
      }
      movedContent.add(TiptapNodes.node(list.type(), nestedAttrs, null, after, null));
    }
    // Content following the original nested list stays after its lifted item.
    movedContent.addAll(
        parentItem.children().subList(location.index() + 1, parentItem.children().size()));
    moved =
        TiptapNodes.node(
            moved.type(), TiptapNodes.attributes(moved), null, movedContent, moved.marks());
    var parentContent = new ArrayList<>(parentItem.children().subList(0, location.index()));
    if (!before.isEmpty()) parentContent.add(withItems(list, before));
    var parentChanged =
        TiptapNodes.node(
            parentItem.type(),
            TiptapNodes.attributes(parentItem),
            null,
            parentContent,
            parentItem.marks());
    var outerItems = new ArrayList<>(outer.children());
    int at = itemIndex(outer, parentItem.blockId());
    outerItems.set(at, parentChanged);
    outerItems.add(at + 1, moved);
    return List.of(new ContentEditOperation.Replace(outer.blockId(), withItems(outer, outerItems)));
  }

  private static int itemIndex(EditorNode list, String id) {
    for (int i = 0; i < list.children().size(); i++)
      if (Objects.equals(list.children().get(i).blockId(), id)) return i;
    throw error("BLOCK_NOT_FOUND", KEY_PATH_ITEM_ID, "该修订的列表没有指定项目。");
  }

  private static EditorNode withItems(EditorNode list, List<EditorNode> items) {
    return TiptapNodes.node(list.type(), TiptapNodes.attributes(list), null, items, list.marks());
  }
}
