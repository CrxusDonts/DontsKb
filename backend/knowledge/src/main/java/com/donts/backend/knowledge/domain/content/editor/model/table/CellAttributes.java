package com.donts.backend.knowledge.domain.content.editor.model.table;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.List;
import java.util.Set;

/**
 * CellAttributes 的不可变类型化属性。
 *
 * @param blockId  块的稳定身份；同时保留字段存在性。
 * @param colspan  单元格跨列数量；同时保留字段存在性。
 * @param rowspan  单元格跨行数量；同时保留字段存在性。
 * @param colwidth 单元格逐列宽度；同时保留字段存在性。
 * @param align    单元格文字对齐方式；同时保留字段存在性。
 */
public record CellAttributes(
    FieldValue<String> blockId,
    FieldValue<Integer> colspan,
    FieldValue<Integer> rowspan,
    FieldValue<List<Integer>> colwidth,
    FieldValue<String> align) {
  public CellAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(colspan);
    NodeRules.requireField(rowspan);
    NodeRules.requireField(colwidth);
    NodeRules.requireField(align);
    NodeRules.blockId(blockId);
    NodeRules.integer(NodeRules.defaulted(colspan, 1), 1, 100);
    NodeRules.integer(NodeRules.defaulted(rowspan, 1), 1, 100);
    NodeRules.choice(align.value(), true, Set.of("left", "center", "right"));
    colwidth = NodeRules.immutableField(colwidth);
    if (colwidth.value() != null) {
      if (colwidth.value().size() != NodeRules.defaulted(colspan, 1)) {
        NodeRules.fail();
      }
      for (Integer width : colwidth.value()) {
        NodeRules.integer(width, 0, 10000);
      }
    }
  }
}
