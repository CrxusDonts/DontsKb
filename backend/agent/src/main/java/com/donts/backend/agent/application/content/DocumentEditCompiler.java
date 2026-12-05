package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.draft.DraftOperations;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsSummaryNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.BiFunction;
import org.apache.commons.lang3.StringUtils;

/**
 * 将高组合的 {@link DocumentEditOp} 编译为知识库公开的 {@link ContentEditOperation}，
 * 并对 {@code replace_text} 执行严格的唯一命中校验（零写入拒绝 {@code not_found} 与 {@code ambiguous_match}）。
 */
final class DocumentEditCompiler {
  /** 错误码：未找到待替换文本。 */
  static final String CODE_NOT_FOUND = "not_found";

  /** 错误码：待替换文本命中多处。 */
  static final String CODE_AMBIGUOUS_MATCH = "ambiguous_match";

  /** 错误码：参数无效。 */
  static final String CODE_INVALID_ARGUMENT = "invalid_argument";

  /** 表格编辑操作类型标识。 */
  private static final String OP_EDIT_TABLE = "edit_table";

  /** 类型字段名。 */
  private static final String FIELD_TYPE = "type";

  /** 块标识字段名。 */
  private static final String FIELD_BLOCK_ID = "blockId";

  private DocumentEditCompiler() {}

  /**
   * 编译一组高组合编辑原语；遇到参数/匹配错误时立即抛出 {@link CompileFailure}，保证零写入。
   *
   * @param ownerId 归属账号标识
   * @param operationId 稳定操作 UUID
   * @param base 当前已核实修订的文档正文
   * @param ops 高组合编辑原语列表
   * @param drafts 知识库草稿 API（用于编译 edit_table 语义操作）
   * @param markdownCompiler Markdown 到原生节点列表的编译回调
   * @return 编译后的底层操作列表与新增/替换产生的原生节点列表
   */
  static CompiledEdits compile(
      String ownerId,
      String operationId,
      DocumentContent base,
      List<DocumentEditOp> ops,
      KnowledgeDraftApi drafts,
      BiFunction<String, String, List<EditorNode>> markdownCompiler) {
    if (ops == null || ops.isEmpty()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "operations 不能为空。", Map.of());
    }
    List<ContentEditOperation> result = new ArrayList<>();
    List<EditorNode> introducedNodes = new ArrayList<>();
    for (int i = 0; i < ops.size(); i++) {
      DocumentEditOp op = ops.get(i);
      if (op == null) {
        throw new CompileFailure(CODE_INVALID_ARGUMENT, "operations[" + i + "] 不能为空。", Map.of());
      }
      switch (op) {
        case DocumentEditOp.ReplaceText replaceText ->
            result.add(compileReplaceText(base.editor(), replaceText));
        case DocumentEditOp.ReplaceBlock replaceBlock ->
            compileReplaceBlock(
                base.editor(), replaceBlock, markdownCompiler, result, introducedNodes);
        case DocumentEditOp.InsertAfter insertAfter ->
            compileInsertAfter(
                base.editor(), insertAfter, markdownCompiler, result, introducedNodes);
        case DocumentEditOp.InsertBefore insertBefore ->
            compileInsertBefore(
                base.editor(), insertBefore, markdownCompiler, result, introducedNodes);
        case DocumentEditOp.DeleteBlock deleteBlock -> result.add(compileDelete(deleteBlock));
        case DocumentEditOp.EditTable editTable ->
            result.addAll(compileEditTable(ownerId, operationId, base, editTable, drafts));
      }
    }
    return new CompiledEdits(List.copyOf(result), List.copyOf(introducedNodes));
  }

  private static ContentEditOperation compileReplaceText(
      EditorNode root, DocumentEditOp.ReplaceText op) {
    if (op.oldText() == null || op.oldText().isEmpty()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "replace_text 必须提供非空 oldText。", Map.of());
    }
    String replacement = op.newText() == null ? "" : op.newText();
    if (op.blockId() != null && !op.blockId().isBlank()) {
      EditorNode target = findBlock(root, op.blockId().strip());
      if (target == null) {
        throw new CompileFailure(
            CODE_NOT_FOUND, "未找到目标块：" + op.blockId(), Map.of(FIELD_BLOCK_ID, op.blockId().strip()));
      }
      if (!isTextEditableBlock(target)) {
        throw new CompileFailure(
            CODE_INVALID_ARGUMENT,
            "目标块不支持 replace_text（仅支持段落、标题、代码块与折叠摘要）：" + op.blockId(),
            Map.of(FIELD_BLOCK_ID, op.blockId().strip()));
      }
      int count = countOccurrencesInBlock(target, op.oldText());
      if (count == 0) {
        throw new CompileFailure(
            CODE_NOT_FOUND,
            "目标块 " + op.blockId() + " 中未找到待替换文本。",
            Map.of(FIELD_BLOCK_ID, op.blockId().strip()));
      }
      if (count > 1) {
        throw new CompileFailure(
            CODE_AMBIGUOUS_MATCH,
            "目标块 " + op.blockId() + " 中命中 " + count + " 处相同文本，请提供更长上下文以唯一定位。",
            Map.of("matches", count, "blockIds", List.of(op.blockId().strip())));
      }
      return new ContentEditOperation.Text(op.blockId().strip(), op.oldText(), replacement, 1);
    }

    List<EditorNode> textBlocks = new ArrayList<>();
    collectTextEditableBlocks(root, textBlocks);
    int totalMatches = 0;
    List<String> matchedBlockIds = new ArrayList<>();
    for (EditorNode candidate : textBlocks) {
      int count = countOccurrencesInBlock(candidate, op.oldText());
      if (count > 0) {
        totalMatches += count;
        if (candidate.blockId() != null) {
          matchedBlockIds.add(candidate.blockId());
        }
      }
    }
    if (totalMatches == 0) {
      throw new CompileFailure(CODE_NOT_FOUND, "文档中未找到待替换文本，请核对最新正文。", Map.of());
    }
    if (totalMatches > 1) {
      throw new CompileFailure(
          CODE_AMBIGUOUS_MATCH,
          "文档中共找到 " + totalMatches + " 处匹配，无法唯一定位；请指定 blockId 或提供更长上下文。",
          Map.of("matches", totalMatches, "blockIds", List.copyOf(matchedBlockIds)));
    }
    return new ContentEditOperation.Text(matchedBlockIds.getFirst(), op.oldText(), replacement, 1);
  }

  private static void compileReplaceBlock(
      EditorNode root,
      DocumentEditOp.ReplaceBlock op,
      BiFunction<String, String, List<EditorNode>> markdownCompiler,
      List<ContentEditOperation> out,
      List<EditorNode> introduced) {
    if (op.blockId() == null || op.blockId().isBlank()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "replace_block 必须提供非空 blockId。", Map.of());
    }
    String targetId = op.blockId().strip();
    AnchorPosition pos = locateBlock(root, null, targetId);
    if (pos == null) {
      throw new CompileFailure(
          CODE_NOT_FOUND, "未找到要替换的块：" + targetId, Map.of(FIELD_BLOCK_ID, targetId));
    }
    List<EditorNode> compiled = markdownCompiler.apply(op.markdown(), op.sandboxPath());
    if (compiled.isEmpty()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "replace_block 替换内容不能为空。", Map.of());
    }
    EditorNode primary = withBlockId(compiled.getFirst(), targetId);
    out.add(new ContentEditOperation.Replace(targetId, primary));
    introduced.add(primary);
    if (compiled.size() > 1) {
      List<EditorNode> rest = List.copyOf(compiled.subList(1, compiled.size()));
      out.add(
          new ContentEditOperation.Insert(pos.parentBlockId(), pos.nextSiblingId(), rest, null));
      introduced.addAll(rest);
    }
  }

  private static void compileInsertAfter(
      EditorNode root,
      DocumentEditOp.InsertAfter op,
      BiFunction<String, String, List<EditorNode>> markdownCompiler,
      List<ContentEditOperation> out,
      List<EditorNode> introduced) {
    List<EditorNode> compiled = markdownCompiler.apply(op.markdown(), op.sandboxPath());
    if (compiled.isEmpty()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "insert_after 插入内容不能为空。", Map.of());
    }
    String parentId = StringUtils.stripToNull(op.parentBlockId());
    String beforeId = null;
    if (op.afterBlockId() != null && !op.afterBlockId().isBlank()) {
      AnchorPosition pos = locateBlock(root, null, op.afterBlockId().strip());
      if (pos == null) {
        throw new CompileFailure(
            CODE_NOT_FOUND,
            "未找到 insert_after 锚点块：" + op.afterBlockId(),
            Map.of(FIELD_BLOCK_ID, op.afterBlockId().strip()));
      }
      parentId = pos.parentBlockId();
      beforeId = pos.nextSiblingId();
    }
    out.add(new ContentEditOperation.Insert(parentId, beforeId, compiled, null));
    introduced.addAll(compiled);
  }

  private static void compileInsertBefore(
      EditorNode root,
      DocumentEditOp.InsertBefore op,
      BiFunction<String, String, List<EditorNode>> markdownCompiler,
      List<ContentEditOperation> out,
      List<EditorNode> introduced) {
    List<EditorNode> compiled = markdownCompiler.apply(op.markdown(), op.sandboxPath());
    if (compiled.isEmpty()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "insert_before 插入内容不能为空。", Map.of());
    }
    String parentId = StringUtils.stripToNull(op.parentBlockId());
    String beforeId = StringUtils.stripToNull(op.beforeBlockId());
    if (beforeId != null) {
      AnchorPosition pos = locateBlock(root, null, beforeId);
      if (pos == null) {
        throw new CompileFailure(
            CODE_NOT_FOUND, "未找到 insert_before 锚点块：" + beforeId, Map.of(FIELD_BLOCK_ID, beforeId));
      }
      parentId = pos.parentBlockId();
    }
    out.add(new ContentEditOperation.Insert(parentId, beforeId, compiled, null));
    introduced.addAll(compiled);
  }

  private static ContentEditOperation compileDelete(DocumentEditOp.DeleteBlock op) {
    List<String> ids =
        op.blockIds().stream()
            .filter(Objects::nonNull)
            .map(String::strip)
            .filter(s -> !s.isEmpty())
            .toList();
    if (ids.isEmpty()) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "delete_block 必须提供至少一个 blockId。", Map.of());
    }
    return new ContentEditOperation.Delete(ids);
  }

  private static List<ContentEditOperation> compileEditTable(
      String ownerId,
      String operationId,
      DocumentContent base,
      DocumentEditOp.EditTable op,
      KnowledgeDraftApi drafts) {
    if (drafts == null) {
      throw new CompileFailure(CODE_INVALID_ARGUMENT, "当前环境不支持语义表格编辑。", Map.of());
    }
    Map<String, Object> raw = new LinkedHashMap<>(op.rawOperation());
    raw.put(FIELD_TYPE, OP_EDIT_TABLE);
    if (op.blockId() != null && !op.blockId().isBlank()) {
      raw.put(FIELD_BLOCK_ID, op.blockId().strip());
    }
    DraftOperations compiled = drafts.operationsExpanded(ownerId, operationId, List.of(raw), base);
    if (!compiled.issues().isEmpty()) {
      DraftIssue first = compiled.issues().getFirst();
      throw new CompileFailure(
          first.code(),
          first.message(),
          first.path() == null ? Map.of() : Map.of("path", first.path()));
    }
    return compiled.operations();
  }

  private static EditorNode withBlockId(EditorNode node, String blockId) {
    Map<String, Object> existing = TiptapNodes.attributes(node);
    Map<String, Object> attrs =
        existing == null ? new LinkedHashMap<>() : new LinkedHashMap<>(existing);
    attrs.put(TiptapAttributes.BLOCK_ID, blockId);
    return TiptapNodes.node(node.type(), attrs, node.text(), node.content(), node.marks());
  }

  private static boolean isTextEditableBlock(EditorNode node) {
    return node instanceof ParagraphNode
        || node instanceof HeadingNode
        || node instanceof CodeBlockNode
        || node instanceof DetailsSummaryNode;
  }

  private static void collectTextEditableBlocks(EditorNode node, List<EditorNode> out) {
    if (isTextEditableBlock(node)) {
      out.add(node);
      return;
    }
    for (EditorNode child : node.children()) {
      collectTextEditableBlocks(child, out);
    }
  }

  private static int countOccurrencesInBlock(EditorNode block, String needle) {
    int count = 0;
    StringBuilder run = new StringBuilder();
    for (EditorNode child : block.children()) {
      if (child instanceof TextNode textNode && textNode.text() != null) {
        run.append(textNode.text());
      } else {
        count += countNonOverlapping(run.toString(), needle);
        run.setLength(0);
      }
    }
    count += countNonOverlapping(run.toString(), needle);
    return count;
  }

  private static int countNonOverlapping(String haystack, String needle) {
    if (haystack.isEmpty() || needle.isEmpty()) {
      return 0;
    }
    int count = 0;
    int index = 0;
    while ((index = haystack.indexOf(needle, index)) >= 0) {
      count++;
      index += needle.length();
    }
    return count;
  }

  private static EditorNode findBlock(EditorNode node, String blockId) {
    if (blockId.equals(node.blockId())) {
      return node;
    }
    for (EditorNode child : node.children()) {
      EditorNode found = findBlock(child, blockId);
      if (found != null) {
        return found;
      }
    }
    return null;
  }

  private static AnchorPosition locateBlock(
      EditorNode parent, String parentBlockId, String targetBlockId) {
    List<EditorNode> children = parent.children();
    for (int i = 0; i < children.size(); i++) {
      EditorNode child = children.get(i);
      if (targetBlockId.equals(child.blockId())) {
        String nextSibling = i + 1 < children.size() ? children.get(i + 1).blockId() : null;
        return new AnchorPosition(parentBlockId, nextSibling);
      }
      AnchorPosition nested = locateBlock(child, child.blockId(), targetBlockId);
      if (nested != null) {
        return nested;
      }
    }
    return null;
  }

  /**
   * 文档节点插入锚点定位信息。
   *
   * @param parentBlockId 父容器块标识（顶层插入时为 null）
   * @param nextSiblingId 插入位置紧随其后的兄弟块标识（追加到末尾时为 null）
   */
  private record AnchorPosition(String parentBlockId, String nextSiblingId) {}

  /**
   * 局部编辑编译结果。
   *
   * @param operations 已编译的底层内容编辑操作列表
   * @param introducedNodes 本次编辑引入的新增或替换节点列表
   */
  record CompiledEdits(List<ContentEditOperation> operations, List<EditorNode> introducedNodes) {}

  /** 局部编辑编译校验失败异常。 */
  static final class CompileFailure extends RuntimeException {
    /** 机器可读错误码。 */
    private final String code;

    /** 结构化错误诊断详情。 */
    private final Map<String, Object> details;

    CompileFailure(String code, String message, Map<String, Object> details) {
      super(message);
      this.code = code;
      this.details = details == null ? Map.of() : Map.copyOf(details);
    }

    String code() {
      return code;
    }

    Map<String, Object> details() {
      return details;
    }
  }
}
