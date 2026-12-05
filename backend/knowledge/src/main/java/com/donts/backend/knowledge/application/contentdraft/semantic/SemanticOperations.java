package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.validation.UuidValidator;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.*;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.domain.content.edit.EditableContent;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.google.common.base.Utf8;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BiFunction;
import java.util.function.Supplier;

/**
 * 将模型的语义操作编译为七类正文变更操作，复用现有保存流程。
 */
public final class SemanticOperations {
  /**
   * 语义操作数组诊断的 JSON Pointer 路径前缀。
   */
  private static final String OPERATIONS_PATH_PREFIX = "/operations/";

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
    this.operation = UuidValidator.requireCanonical(operation);
    this.tree = new EditableContent(base.editor());
    this.nativeOperations = nativeOperations;
  }

  public static boolean containsSemantic(Object input) {
    return input instanceof List<?> list
        && list.stream()
            .anyMatch(
                raw ->
                    raw instanceof Map<?, ?> map
                        && map.get(TiptapWireKeys.TYPE) instanceof String rawType
                        && SemanticOperationType.findByCode(rawType).isPresent());
  }

  public DraftOperations compile(Object input) {
    return compile(input, 65536);
  }

  public DraftOperations compile(Object input, int maxBytes) {
    if (!(input instanceof List<?> list)
        || list.size() > 100
        || Utf8.encodedLength(JsonUtils.toJson(input)) > maxBytes) {
      return problem(
          0, error(DraftIssueCode.INVALID_ARGUMENT, "", "最多100项操作，且不能超过当前准备字节预算。").issue());
    }
    List<ContentEditOperation> plan = new ArrayList<>();
    List<MarkdownWarning> warnings = new ArrayList<>();
    for (int index = 0; index < list.size(); index++) {
      try {
        Map<String, Object> raw = object(list.get(index));
        String type = text(raw, TiptapWireKeys.TYPE);
        SemanticOperationType semanticType = SemanticOperationType.findByCode(type).orElse(null);
        int[] sequence = {0};
        final int position = index;
        Supplier<String> ids =
            () ->
                UUID.nameUUIDFromBytes(
                        (operation + ":semantic:" + position + ":" + sequence[0]++)
                            .getBytes(StandardCharsets.UTF_8))
                    .toString();
        List<ContentEditOperation> edits;
        if (semanticType == SemanticOperationType.FORMAT_TEXT) {
          edits =
              List.of(SemanticText.format(tree.node(text(raw, TiptapAttributes.BLOCK_ID)), raw));
        } else if (semanticType == SemanticOperationType.EDIT_TABLE) {
          List<EditorNode> replacement = null;
          if (TableEditAction.SET_CELL_CONTENT.getCode().equals(raw.get("action"))) {
            DraftOperations content =
                nativeOperations.apply(
                    index,
                    Map.of(
                        TiptapWireKeys.TYPE,
                        ContentEditOperationType.SET_CONTENT.getCode(),
                        TiptapAttributes.BLOCK_ID,
                        text(raw, "cellId"),
                        TiptapWireKeys.CONTENT,
                        list(raw, TiptapWireKeys.CONTENT)));
            if (!content.issues().isEmpty()) {
              return problem(index, content.issues().getFirst());
            }
            replacement =
                ((ContentEditOperation.Content) content.operations().getFirst()).content();
          }
          edits =
              List.of(
                  new TableEdits(tree.node(text(raw, TiptapAttributes.BLOCK_ID)), ids)
                      .compile(raw, replacement));
        } else if (semanticType != null) {
          edits = new StructureEdits(ids).compile(tree.finish(), raw, warnings);
        } else {
          DraftOperations nativeResult = nativeOperations.apply(index, raw);
          if (!nativeResult.issues().isEmpty()) {
            return problem(index, nativeResult.issues().getFirst());
          }
          warnings.addAll(nativeResult.warnings());
          edits = nativeResult.operations();
        }
        for (ContentEditOperation edit : edits) {
          apply(edit);
          plan.add(edit);
          if (plan.size() > 100) {
            throw error(DraftIssueCode.OPERATION_BUDGET_EXHAUSTED, "", "语义展开后的正式计划最多100项，请缩小范围。");
          }
        }
      } catch (Problem issue) {
        return problem(index, issue.issue());
      } catch (BusinessException invalid) {
        if (invalid.getCode() != ErrorCode.INVALID_INPUT
            && invalid.getCode() != ErrorCode.PAYLOAD_TOO_LARGE) {
          throw invalid;
        }
        return problem(
            index,
            DraftIssue.of(
                DraftIssueCode.CONTENT_STRUCTURE_INVALID, "", "该操作不符合当前块结构、身份或预算，请读取原生内容后修正。"));
      }
    }
    try {
      tree.finish();
    } catch (BusinessException invalid) {
      return problem(
          Math.max(0, list.size() - 1),
          DraftIssue.of(DraftIssueCode.CONTENT_STRUCTURE_INVALID, "", "最终组合结构不满足原生全文规则。"));
    }
    return new DraftOperations(plan, List.of(), warnings.stream().distinct().toList());
  }

  private static DraftOperations problem(int index, DraftIssue issue) {
    String path =
        issue.path().startsWith(OPERATIONS_PATH_PREFIX)
            ? issue.path().replaceFirst("/operations/0", OPERATIONS_PATH_PREFIX + index)
            : OPERATIONS_PATH_PREFIX + index + issue.path();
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
                Map<String, Object> attrs = StructureEdits.attrs(old);
                attrs.putAll(value.attributes());
                return TiptapNodes.node(old.type(), attrs, old.text(), old.content(), old.marks());
              });
      case ContentEditOperation.Text value ->
          tree.replaceText(
              value.blockId(),
              value.text(),
              value.replacement(),
              Objects.requireNonNullElse(value.expectedOccurrences(), 1));
      case ContentEditOperation.Move value ->
          tree.move(value.blockIds(), value.parentBlockId(), value.beforeBlockId());
      case ContentEditOperation.Delete value -> tree.delete(value.blockIds());
    }
  }
}
