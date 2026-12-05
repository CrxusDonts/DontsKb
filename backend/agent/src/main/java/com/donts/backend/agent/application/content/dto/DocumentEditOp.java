package com.donts.backend.agent.application.content.dto;

import java.util.List;
import java.util.Map;

/**
 * 面向模型的 6 种简洁文档局部编辑原语。
 */
public sealed interface DocumentEditOp {
  /**
   * 精确文本替换：若省略 blockId 则在全文文本块中查找唯一命中；0 次命中返回 not_found，多次命中返回 ambiguous_match。
   *
   * @param blockId 可选目标块标识
   * @param oldText 待替换的非空原文片段
   * @param newText 替换后的新文本（可为空字符串表示删除）
   */
  record ReplaceText(String blockId, String oldText, String newText) implements DocumentEditOp {}

  /**
   * 整块替换：用编译后的 Markdown 节点替换目标块（首节点保留原 blockId）。
   *
   * @param blockId 目标块标识
   * @param markdown 替换用的 Markdown 正文
   * @param sandboxPath 可选沙箱工作区 Markdown 文件路径
   */
  record ReplaceBlock(String blockId, String markdown, String sandboxPath)
      implements DocumentEditOp {}

  /**
   * 在指定块之后插入编译后的 Markdown 块集合。
   *
   * @param afterBlockId 锚点块标识（为空时追加到父容器末尾）
   * @param parentBlockId 可选父容器块标识（为空时默认文档根）
   * @param markdown 待插入的 Markdown 正文
   * @param sandboxPath 可选沙箱工作区 Markdown 文件路径
   */
  record InsertAfter(String afterBlockId, String parentBlockId, String markdown, String sandboxPath)
      implements DocumentEditOp {}

  /**
   * 在指定块之前插入编译后的 Markdown 块集合。
   *
   * @param beforeBlockId 锚点块标识（为空时追加到父容器末尾）
   * @param parentBlockId 可选父容器块标识（为空时默认文档根）
   * @param markdown 待插入的 Markdown 正文
   * @param sandboxPath 可选沙箱工作区 Markdown 文件路径
   */
  record InsertBefore(
      String beforeBlockId, String parentBlockId, String markdown, String sandboxPath)
      implements DocumentEditOp {}

  /**
   * 删除一个或多个互不重叠的块子树。
   *
   * @param blockIds 待删除块标识列表
   */
  record DeleteBlock(List<String> blockIds) implements DocumentEditOp {
    public DeleteBlock {
      blockIds = blockIds == null ? List.of() : List.copyOf(blockIds);
    }
  }

  /**
   * 语义表格编辑（透传至 KnowledgeDraftApi 语义表格编译器）。
   *
   * @param blockId 目标表格块标识
   * @param rawOperation 完整语义表格编辑参数映射（含 type="edit_table"、blockId、action 等）
   */
  record EditTable(String blockId, Map<String, Object> rawOperation) implements DocumentEditOp {
    public EditTable {
      rawOperation = rawOperation == null ? Map.of() : Map.copyOf(rawOperation);
    }
  }
}
