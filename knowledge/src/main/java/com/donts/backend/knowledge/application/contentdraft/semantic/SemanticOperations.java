package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.draft.*;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.domain.content.edit.EditableContent;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BiFunction;

/**
 * 模型语义操作的协议编译器；输出始终是既有正式7类操作而非第二套保存协议。
 */
public final class SemanticOperations {
  /**
   * 操作判别字段。
   */
  private static final String TYPE = "type";

  /**
   * 已读块身份。
   */
  private static final String BLOCK_ID = "blockId";

  /**
   * 稳定语义协议字段或诊断。
   */
  private static final String KEY_PATH_OPERATIONS = "/operations/";

  /**
   * 闭合的语义适配目录。
   */
  private static final Set<String> SEMANTIC =
      Set.of(
          "format_text",
          "convert_block",
          "wrap_blocks",
          "unwrap_block",
          "edit_list",
          "edit_columns",
          "edit_table");

  /**
   * 正式原生操作的适配回调，仍使用相同知识规则。
   */
  private final BiFunction<Integer, Map<String, Object>, DraftOperations> nativeOperations;

  /**
   * 同一计划的暂存树。
   */
  private final EditableContent tree;

  /**
   * 稳定计划操作身份。
   */
  private final String operation;

  public SemanticOperations(
      String operation,
      DocumentContent base,
      BiFunction<Integer, Map<String, Object>, DraftOperations> nativeOperations) {
    this.operation = UUID.fromString(operation).toString();
    this.tree = new EditableContent(base.editor());
    this.nativeOperations = nativeOperations;
  }

  public static boolean containsSemantic(Object input) {
    return input instanceof List<?> list
        && list.stream()
            .anyMatch(raw -> raw instanceof Map<?, ?> map && SEMANTIC.contains(map.get(TYPE)));
  }

  public DraftOperations compile(Object input) {
    return compile(input, 65536);
  }

  public DraftOperations compile(Object input, int maxBytes) {
    if (!(input instanceof List<?> list)
        || list.size() > 100
        || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > maxBytes)
      return problem(0, error("INVALID_ARGUMENT", "", "最多100项操作，且不能超过当前准备字节预算。").issue());
    List<ContentEditOperation> plan = new ArrayList<>();
    List<MarkdownWarning> warnings = new ArrayList<>();
    for (int index = 0; index < list.size(); index++) {
      try {
        var raw = object(list.get(index));
        String type = text(raw, TYPE);
        int[] sequence = {0};
        final int position = index;
        java.util.function.Supplier<String> ids =
            () ->
                UUID.nameUUIDFromBytes(
                        (operation + ":semantic:" + position + ":" + sequence[0]++)
                            .getBytes(StandardCharsets.UTF_8))
                    .toString();
        List<ContentEditOperation> edits;
        if (type.equals("format_text"))
          edits = List.of(SemanticText.format(tree.node(text(raw, BLOCK_ID)), raw));
        else if (type.equals("edit_table")) {
          List<EditorNode> replacement = null;
          if ("set_cell_content".equals(raw.get("action"))) {
            var content =
                nativeOperations.apply(
                    index,
                    Map.of(
                        TYPE,
                        "set_content",
                        BLOCK_ID,
                        text(raw, "cellId"),
                        "content",
                        list(raw, "content")));
            if (!content.issues().isEmpty()) return problem(index, content.issues().getFirst());
            replacement =
                ((ContentEditOperation.Content) content.operations().getFirst()).content();
          }
          edits =
              List.of(
                  new TableEdits(tree.node(text(raw, BLOCK_ID)), ids).compile(raw, replacement));
        } else if (SEMANTIC.contains(type))
          edits = new StructureEdits(ids).compile(tree.finish(), raw, warnings);
        else {
          var nativeResult = nativeOperations.apply(index, raw);
          if (!nativeResult.issues().isEmpty())
            return problem(index, nativeResult.issues().getFirst());
          warnings.addAll(nativeResult.warnings());
          edits = nativeResult.operations();
        }
        for (var edit : edits) {
          apply(edit);
          plan.add(edit);
          if (plan.size() > 100)
            throw error("OPERATION_BUDGET_EXHAUSTED", "", "语义展开后的正式计划最多100项，请缩小范围。");
        }
      } catch (Problem issue) {
        return problem(index, issue.issue());
      } catch (BusinessException invalid) {
        if (invalid.getCode() != ErrorCode.INVALID_INPUT
            && invalid.getCode() != ErrorCode.PAYLOAD_TOO_LARGE) throw invalid;
        return problem(
            index,
            new DraftIssue(
                "CONTENT_STRUCTURE_INVALID", "", "该操作不符合当前块结构、身份或预算，请读取原生内容后修正。", null, Map.of()));
      }
    }
    try {
      tree.finish();
    } catch (BusinessException invalid) {
      return problem(
          Math.max(0, list.size() - 1),
          new DraftIssue("CONTENT_STRUCTURE_INVALID", "", "最终组合结构不满足原生全文规则。", null, Map.of()));
    }
    return new DraftOperations(plan, List.of(), warnings.stream().distinct().toList());
  }

  private static DraftOperations problem(int index, DraftIssue issue) {
    String path =
        issue.path().startsWith(KEY_PATH_OPERATIONS)
            ? issue.path().replaceFirst("/operations/0", KEY_PATH_OPERATIONS + index)
            : KEY_PATH_OPERATIONS + index + issue.path();
    return new DraftOperations(
        List.of(),
        List.of(
            new DraftIssue(issue.code(), path, issue.message(), issue.actual(), issue.expected())),
        List.of());
  }

  private void apply(ContentEditOperation operation) {
    switch (operation) {
      case ContentEditOperation.Insert value ->
          tree.insert(value.parentBlockId(), value.beforeBlockId(), value.nodes());
      case ContentEditOperation.Replace value -> tree.replace(value.blockId(), value.node());
      case ContentEditOperation.Content value -> tree.setContent(value.blockId(), value.content());
      case ContentEditOperation.Attributes value ->
          tree.setAttributes(
              value.blockId(),
              old -> {
                var attrs = StructureEdits.attrs(old);
                attrs.putAll(value.attributes());
                return TiptapNodes.node(old.type(), attrs, old.text(), old.content(), old.marks());
              });
      case ContentEditOperation.Text value ->
          tree.replaceText(
              value.blockId(),
              value.text(),
              value.replacement(),
              value.expectedOccurrences() == null ? 1 : value.expectedOccurrences());
      case ContentEditOperation.Move value ->
          tree.move(value.blockIds(), value.parentBlockId(), value.beforeBlockId());
      case ContentEditOperation.Delete value -> tree.delete(value.blockIds());
    }
  }
}
