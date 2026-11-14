package com.donts.backend.knowledge.application.contentdraft.semantic;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * {@link SemanticOperationType#EDIT_TABLE} 支持的子动作类型。
 */
@Getter
@RequiredArgsConstructor
public enum TableEditAction {
  /**
   * 替换单元格内块内容。
   */
  SET_CELL_CONTENT("set_cell_content", "替换单元格内块内容"),

  /**
   * 插入表格行。
   */
  INSERT_ROW("insert_row", "插入表格行"),

  /**
   * 插入表格列。
   */
  INSERT_COLUMN("insert_column", "插入表格列"),

  /**
   * 删除表格行。
   */
  DELETE_ROW("delete_row", "删除表格行"),

  /**
   * 删除表格列。
   */
  DELETE_COLUMN("delete_column", "删除表格列"),

  /**
   * 合并矩形区域单元格。
   */
  MERGE_CELLS("merge_cells", "合并矩形区域单元格"),

  /**
   * 拆分已合并单元格。
   */
  SPLIT_CELL("split_cell", "拆分已合并单元格"),

  /**
   * 切换表头行或表头列状态。
   */
  SET_HEADER("set_header", "切换表头行或表头列状态"),

  /**
   * 设置列宽。
   */
  SET_COLUMN_WIDTH("set_column_width", "设置列宽"),

  /**
   * 设置单元格对齐方式。
   */
  SET_CELL_ALIGNMENT("set_cell_alignment", "设置单元格对齐方式");

  /**
   * 稳定动作编码。
   */
  private final String code;

  /**
   * 中文动作说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找表格子动作。
   *
   * @param code 动作编码
   * @return 匹配的枚举项
   */
  public static Optional<TableEditAction> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (TableEditAction action : values()) {
      if (action.code.equals(code)) {
        return Optional.of(action);
      }
    }
    return Optional.empty();
  }

  /**
   * 返回全部表格编辑子动作编码列表。
   *
   * @return 全部动作编码
   */
  public static List<String> codes() {
    return Arrays.stream(values()).map(TableEditAction::getCode).toList();
  }
}
