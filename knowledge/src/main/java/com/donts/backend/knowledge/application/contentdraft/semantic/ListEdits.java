package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.draft.DraftIssueCode;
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
   * 列表语义动作字段名。
   */
  private static final String ACTION_FIELD = "action";

  /**
   * 列表转换目标种类字段名。
   */
  private static final String KIND_FIELD = "kind";

  /**
   * 列表项身份字段名。
   */
  private static final String ITEM_ID_FIELD = "itemId";

  /**
   * 插入位置索引字段名。
   */
  private static final String INDEX_FIELD = "index";

  /**
   * 新建列表项文本内容字段名。
   */
  private static final String TEXT_FIELD = "text";

  /**
   * 列表块身份字段诊断路径。
   */
  private static final String BLOCK_ID_PATH = "/blockId";

  /**
   * 列表动作字段诊断路径。
   */
  private static final String ACTION_PATH = "/action";

  /**
   * 列表种类字段诊断路径。
   */
  private static final String KIND_PATH = "/kind";

  /**
   * 列表项身份字段诊断路径。
   */
  private static final String ITEM_ID_PATH = "/itemId";

  /**
   * 任务项勾选字段诊断路径。
   */
  private static final String CHECKED_PATH = "/checked";

  /**
   * 列表转换去掉任务勾选时的告警说明。
   */
  private static final String TASK_CONVERT_WARNING_DESC = "任务列表转换后不再保存勾选状态，项目正文及身份保留。";

  /**
   * 稳定新身份。
   */
  private final Supplier<String> ids;

  List<ContentEditOperation> compile(
      EditorNode root, Map<String, Object> input, List<MarkdownWarning> warnings) {
    EditorNode list = StructureEdits.locate(root, text(input, TiptapAttributes.BLOCK_ID)).node();
    if (!Set.of(EditorNodeType.BULLET_LIST, EditorNodeType.ORDERED_LIST, EditorNodeType.TASK_LIST)
        .contains(list.type())) {
      throw error(DraftIssueCode.LIST_TARGET_INVALID, BLOCK_ID_PATH, "目标必须是已读列表。");
    }
    ListEditAction action =
        ListEditAction.findByCode(text(input, ACTION_FIELD))
            .orElseThrow(() -> error(DraftIssueCode.UNSUPPORTED_ACTION, ACTION_PATH, "不支持该列表操作。"));
    EditorNode result = null;
    switch (action) {
      case CONVERT -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, KIND_FIELD, TiptapAttributes.START);
        EditorNodeType targetType =
            EditorNodeType.findByCode(text(input, KIND_FIELD))
                .filter(
                    type ->
                        type == EditorNodeType.BULLET_LIST
                            || type == EditorNodeType.ORDERED_LIST
                            || type == EditorNodeType.TASK_LIST)
                .orElseThrow(
                    () -> error(DraftIssueCode.LIST_KIND_INVALID, KIND_PATH, "仅支持三种原生列表。"));
        Map<String, Object> attrs = new LinkedHashMap<>();
        attrs.put(TiptapAttributes.BLOCK_ID, list.blockId());
        if (targetType == EditorNodeType.ORDERED_LIST) {
          int existingStart =
              list.type() == EditorNodeType.ORDERED_LIST
                      && TiptapNodes.attributes(list).get(TiptapAttributes.START)
                          instanceof Number n
                  ? n.intValue()
                  : 1;
          attrs.put(
              TiptapAttributes.START,
              integer(input, TiptapAttributes.START, existingStart, 1, 999999999));
          if (list.type() == EditorNodeType.ORDERED_LIST
              && TiptapNodes.attributes(list).containsKey(TiptapAttributes.LIST_TYPE)) {
            attrs.put(
                TiptapAttributes.LIST_TYPE,
                TiptapNodes.attributes(list).get(TiptapAttributes.LIST_TYPE));
          }
        }
        boolean targetTask = targetType == EditorNodeType.TASK_LIST;
        List<EditorNode> items = new ArrayList<>();
        for (EditorNode item : list.children()) {
          Map<String, Object> itemAttrs = new LinkedHashMap<>();
          itemAttrs.put(TiptapAttributes.BLOCK_ID, item.blockId());
          if (targetTask) {
            itemAttrs.put(
                TiptapAttributes.CHECKED,
                list.type() == EditorNodeType.TASK_LIST
                    ? TiptapNodes.attributes(item).get(TiptapAttributes.CHECKED)
                    : false);
          }
          items.add(
              TiptapNodes.node(
                  targetTask ? EditorNodeType.TASK_ITEM : EditorNodeType.LIST_ITEM,
                  itemAttrs,
                  null,
                  item.content(),
                  item.marks()));
        }
        if (list.type() == EditorNodeType.TASK_LIST && !targetTask) {
          warnings.add(
              MarkdownWarningCode.TASK_CHECKED_STATE_REMOVED.toWarning(TASK_CONVERT_WARNING_DESC));
        }
        result = TiptapNodes.node(targetType, attrs, null, items, list.marks());
      }
      case SET_START -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, TiptapAttributes.START);
        if (list.type() != EditorNodeType.ORDERED_LIST) {
          throw error(DraftIssueCode.LIST_KIND_INVALID, ACTION_PATH, "仅有序列表具有起始编号。");
        }
        Map<String, Object> attrs = StructureEdits.attrs(list);
        attrs.put(TiptapAttributes.START, integer(input, TiptapAttributes.START, 1, 1, 999999999));
        result = TiptapNodes.node(list.type(), attrs, null, list.content(), list.marks());
      }
      case SET_CHECKED -> {
        fields(
            input,
            TiptapAttributes.BLOCK_ID,
            ACTION_FIELD,
            ITEM_ID_FIELD,
            TiptapAttributes.CHECKED);
        if (!input.containsKey(TiptapAttributes.CHECKED)) {
          throw error(DraftIssueCode.INVALID_ARGUMENT, CHECKED_PATH, "必须明确提供要设置的布尔值。");
        }
        if (list.type() != EditorNodeType.TASK_LIST) {
          throw error(DraftIssueCode.LIST_KIND_INVALID, ACTION_PATH, "仅任务列表具有勾选状态。");
        }
        List<EditorNode> items = new ArrayList<>(list.children());
        int index = itemIndex(list, text(input, ITEM_ID_FIELD));
        EditorNode old = items.get(index);
        Map<String, Object> attrs = StructureEdits.attrs(old);
        attrs.put(TiptapAttributes.CHECKED, flag(input, TiptapAttributes.CHECKED, false));
        items.set(index, TiptapNodes.node(old.type(), attrs, null, old.content(), old.marks()));
        result = withItems(list, items);
      }
      case INSERT_ITEM -> {
        fields(
            input,
            TiptapAttributes.BLOCK_ID,
            ACTION_FIELD,
            INDEX_FIELD,
            TEXT_FIELD,
            TiptapAttributes.CHECKED);
        int index = integer(input, INDEX_FIELD, list.children().size(), 0, list.children().size());
        ParagraphNode paragraph =
            new ParagraphNode(ids.get(), List.of(new TextNode(text(input, TEXT_FIELD), null)));
        Map<String, Object> attrs = new LinkedHashMap<>();
        attrs.put(TiptapAttributes.BLOCK_ID, ids.get());
        boolean task = list.type() == EditorNodeType.TASK_LIST;
        if (task) {
          attrs.put(TiptapAttributes.CHECKED, flag(input, TiptapAttributes.CHECKED, false));
        } else if (input.containsKey(TiptapAttributes.CHECKED)) {
          throw error(DraftIssueCode.LIST_KIND_INVALID, CHECKED_PATH, "普通列表不能声明任务状态。");
        }
        EditorNode item =
            TiptapNodes.node(
                task ? EditorNodeType.TASK_ITEM : EditorNodeType.LIST_ITEM,
                attrs,
                null,
                List.of(paragraph),
                null);
        List<EditorNode> items = new ArrayList<>(list.children());
        items.add(index, item);
        result = withItems(list, items);
      }
      case DELETE_ITEM -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, ITEM_ID_FIELD);
        List<EditorNode> items = new ArrayList<>(list.children());
        items.remove(itemIndex(list, text(input, ITEM_ID_FIELD)));
        if (items.isEmpty()) {
          throw error(DraftIssueCode.LIST_EMPTY, ITEM_ID_PATH, "不能隐式删除整个列表；需要明确delete_blocks。");
        }
        result = withItems(list, items);
      }
      case INDENT_ITEM -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, ITEM_ID_FIELD);
        int index = itemIndex(list, text(input, ITEM_ID_FIELD));
        if (index == 0) {
          throw error(DraftIssueCode.LIST_INDENT_INVALID, ITEM_ID_PATH, "第一个项目没有可缩进的前项。");
        }
        List<EditorNode> items = new ArrayList<>(list.children());
        EditorNode item = items.remove(index);
        EditorNode previous = items.get(index - 1);
        List<EditorNode> content = new ArrayList<>(previous.children());
        if (!content.isEmpty() && content.getLast().type() == list.type()) {
          EditorNode nested = content.removeLast();
          List<EditorNode> nestedItems = new ArrayList<>(nested.children());
          nestedItems.add(item);
          content.add(withItems(nested, nestedItems));
        } else {
          Map<String, Object> attrs = StructureEdits.attrs(list);
          attrs.put(TiptapAttributes.BLOCK_ID, ids.get());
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
      case OUTDENT_ITEM -> {
        return outdent(root, list, input);
      }
    }
    return List.of(new ContentEditOperation.Replace(list.blockId(), result));
  }

  private List<ContentEditOperation> outdent(
      EditorNode root, EditorNode list, Map<String, Object> input) {
    fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, ITEM_ID_FIELD);
    StructureEdits.Located location = StructureEdits.locate(root, list.blockId());
    EditorNode parentItem = location.parent();
    if (parentItem.type() != EditorNodeType.LIST_ITEM
        && parentItem.type() != EditorNodeType.TASK_ITEM) {
      throw error(DraftIssueCode.LIST_OUTDENT_INVALID, BLOCK_ID_PATH, "只有嵌套列表中的项目可减少层级。");
    }
    EditorNode outer = StructureEdits.locate(root, parentItem.blockId()).parent();
    if (outer.type() != list.type()) {
      throw error(DraftIssueCode.LIST_OUTDENT_INVALID, BLOCK_ID_PATH, "跨列表类别减少层级需先显式转换类别。");
    }
    int index = itemIndex(list, text(input, ITEM_ID_FIELD));
    EditorNode moved = list.children().get(index);
    List<EditorNode> before = new ArrayList<>(list.children().subList(0, index));
    List<EditorNode> after =
        new ArrayList<>(list.children().subList(index + 1, list.children().size()));
    List<EditorNode> movedContent = new ArrayList<>(moved.children());
    if (!after.isEmpty()) {
      Map<String, Object> nestedAttrs = StructureEdits.attrs(list);
      if (!before.isEmpty()) {
        nestedAttrs.put(TiptapAttributes.BLOCK_ID, ids.get());
      }
      if (list.type() == EditorNodeType.ORDERED_LIST) {
        int start = ((Number) nestedAttrs.getOrDefault(TiptapAttributes.START, 1)).intValue();
        nestedAttrs.put(TiptapAttributes.START, start + index + 1);
      }
      movedContent.add(TiptapNodes.node(list.type(), nestedAttrs, null, after, null));
    }
    // 原嵌套列表之后的内容仍排在提升后的列表项之后。
    movedContent.addAll(
        parentItem.children().subList(location.index() + 1, parentItem.children().size()));
    moved =
        TiptapNodes.node(
            moved.type(), TiptapNodes.attributes(moved), null, movedContent, moved.marks());
    List<EditorNode> parentContent =
        new ArrayList<>(parentItem.children().subList(0, location.index()));
    if (!before.isEmpty()) {
      parentContent.add(withItems(list, before));
    }
    EditorNode parentChanged =
        TiptapNodes.node(
            parentItem.type(),
            TiptapNodes.attributes(parentItem),
            null,
            parentContent,
            parentItem.marks());
    List<EditorNode> outerItems = new ArrayList<>(outer.children());
    int at = itemIndex(outer, parentItem.blockId());
    outerItems.set(at, parentChanged);
    outerItems.add(at + 1, moved);
    return List.of(new ContentEditOperation.Replace(outer.blockId(), withItems(outer, outerItems)));
  }

  private static int itemIndex(EditorNode list, String id) {
    for (int i = 0; i < list.children().size(); i++) {
      if (Objects.equals(list.children().get(i).blockId(), id)) {
        return i;
      }
    }
    throw error(DraftIssueCode.BLOCK_NOT_FOUND, ITEM_ID_PATH, "该修订的列表没有指定项目。");
  }

  private static EditorNode withItems(EditorNode list, List<EditorNode> items) {
    return TiptapNodes.node(list.type(), TiptapNodes.attributes(list), null, items, list.marks());
  }
}
