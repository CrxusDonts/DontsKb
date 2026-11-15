package com.donts.backend.knowledge.domain.content.editor.model.table;

import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;

/**
 * 表格格子的明确角色，向表格声明自身跨度与列宽。
 */
public interface CellNode extends EditorNode {
  CellAttributes attributes();

  int colspan();

  int rowspan();
}
