package com.donts.backend.knowledge.domain.content.editor.model.table;

import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import java.util.ArrayList;
import java.util.List;

/**
 * table 原生节点，构造时即保证自身直接结构合法。
 *
 * @param attributes 类型化原生属性；null 保留属性对象缺省。
 * @param text 原生文本字段，仅文字节点允许非空。
 * @param content 原生有序子节点，保留缺省与空集合。
 * @param marks 原生样式集合，保留缺省与空集合。
 */
public record TableNode(
    BlockAttributes attributes, String text, List<EditorNode> content, List<EditorMark> marks)
    implements BlockNode {
  public TableNode {
    content = NodeRules.immutable(content);
    marks = NodeRules.immutable(marks);
    NodeRules.styles(marks, false);
    if (attributes == null) {
      NodeRules.fail();
    }
    NodeRules.noText(text);
    NodeRules.children(content, true, TableRowNode.class);
    validateGrid(content);
  }

  @Override
  public EditorNodeType type() {
    return EditorNodeType.TABLE;
  }

  @Override
  public String blockId() {
    return attributes.blockId().value();
  }

  private static void validateGrid(List<EditorNode> rows) {
    if (rows.size() > 100) {
      NodeRules.fail();
    }
    boolean[][] occupied = new boolean[rows.size()][100];
    List<PlacedCell> placed = new ArrayList<>();
    int width = 0;
    // 1. 按具体格子的声明检查覆盖，禁止越界、重叠与缺格。
    for (int row = 0; row < rows.size(); row++) {
      int column = 0;
      for (EditorNode child : rows.get(row).children()) {
        CellNode cell = (CellNode) child;
        while (column < 100 && occupied[row][column]) {
          column++;
        }
        int colspan = cell.colspan();
        int rowspan = cell.rowspan();
        if (column + colspan > 100 || row + rowspan > rows.size()) {
          NodeRules.fail();
        }
        for (int y = row; y < row + rowspan; y++) {
          for (int x = column; x < column + colspan; x++) {
            if (occupied[y][x]) {
              NodeRules.fail();
            }
            occupied[y][x] = true;
          }
        }
        List<Integer> widths = cell.attributes().colwidth().value();
        placed.add(new PlacedCell(column, colspan, widths));
        column += colspan;
        width = Math.max(width, column);
      }
    }
    if (width == 0) {
      NodeRules.fail();
    }
    for (boolean[] row : occupied) {
      for (int column = 0; column < width; column++) {
        if (!row[column]) {
          NodeRules.fail();
        }
      }
    }
    validateColumnWidths(placed);
  }

  /**
   * 汇总并核对整张表的列宽声明，独立于格子占位和合并几何。
   */
  private static void validateColumnWidths(List<PlacedCell> placed) {
    int[] expectedWidths = new int[100];
    for (PlacedCell cell : placed) {
      for (int part = 0; part < cell.colspan(); part++) {
        int column = cell.column() + part;
        int declared = cell.widths() == null ? 0 : cell.widths().get(part);
        if (declared > 0 && expectedWidths[column] > 0 && expectedWidths[column] != declared) {
          NodeRules.fail();
        }
        if (declared > 0) {
          expectedWidths[column] = declared;
        }
      }
    }
    // 有列声明宽度时，每个覆盖该列的格子必须给出相同声明。
    for (PlacedCell cell : placed) {
      for (int part = 0; part < cell.colspan(); part++) {
        int declared = cell.widths() == null ? 0 : cell.widths().get(part);
        if (expectedWidths[cell.column() + part] != declared) {
          NodeRules.fail();
        }
      }
    }
  }

  /**
   * 已定位格子的跨度和声明宽度。
   *
   * @param column 格子的起始列。
   * @param colspan 格子的跨列数量。
   * @param widths 格子的逐列声明宽度。
   */
  private record PlacedCell(int column, int colspan, List<Integer> widths) {}
}
