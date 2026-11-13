package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import java.util.*;
import java.util.function.Supplier;

/**
 * 按当前网格操作跨度；子内容始终是原生节点，绝不降为字符串。
 */
public final class TableEdits {
  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_ACTION = "action";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_BLOCK_ID = "blockId";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_INDEX = "index";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_HEADER = "header";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_COLUMN = "column";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_CELL_ID = "cellId";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_TABLE_RANGE_INVALID = "TABLE_RANGE_INVALID";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_ALIGN = "align";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_TABLE_DIMENSIONS_INVALID = "TABLE_DIMENSIONS_INVALID";

  /**
   * 稳定表格协议字段或诊断。
   */
  private static final String KEY_PATH_INDEX = "/index";

  /**
   * 已校验的原表，提供表级属性。
   */
  private final EditorNode table;

  /**
   * 本次稳定新身份。
   */
  private final Supplier<String> ids;

  /**
   * 按行保留稳定身份和原始行表示。
   */
  private final List<String> rows = new ArrayList<>();

  /**
   * 未修改行的原字段，用于保留显式空集合语义。
   */
  private final Map<String, EditorNode> originalRows = new HashMap<>();

  /**
   * 占据网格的单元格及其起点。
   */
  private final List<Cell> cells = new ArrayList<>();

  /**
   * 当前全列宽度，0表示未声明。
   */
  private final List<Integer> widths = new ArrayList<>();

  public TableEdits(EditorNode table, Supplier<String> ids) {
    if (table.type() != EditorNodeType.TABLE)
      throw error("TABLE_TARGET_INVALID", "/blockId", "目标必须是已读表格。");
    this.table = table;
    this.ids = ids;
    for (int r = 0; r < table.children().size(); r++) {
      var row = table.children().get(r);
      rows.add(row.blockId());
      originalRows.put(row.blockId(), row);
      int c = 0;
      for (var child : row.children()) {
        while (covering(r, c) != null) c++;
        CellNode node = (CellNode) child;
        var placed = new Cell(child, r, c, node.rowspan(), node.colspan());
        cells.add(placed);
        c += node.colspan();
        while (widths.size() < c) widths.add(0);
        var columnWidths = node.attributes().colwidth().value();
        if (columnWidths != null)
          for (int j = 0; j < node.colspan(); j++)
            widths.set(placed.column + j, columnWidths.get(j));
      }
    }
  }

  public ContentEditOperation compile(Map<String, Object> input, List<EditorNode> replacement) {
    String action = text(input, KEY_ACTION);
    switch (action) {
      case "insert_row" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_INDEX, KEY_HEADER);
        insertRow(
            integer(input, KEY_INDEX, rows.size(), 0, rows.size()), flag(input, KEY_HEADER, false));
      }
      case "insert_column" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_INDEX, KEY_HEADER);
        insertColumn(
            integer(input, KEY_INDEX, widths.size(), 0, widths.size()),
            flag(input, KEY_HEADER, false));
      }
      case "delete_row" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_INDEX);
        deleteRow(integer(input, KEY_INDEX, -1, 0, rows.size() - 1));
      }
      case "delete_column" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_INDEX);
        deleteColumn(integer(input, KEY_INDEX, -1, 0, widths.size() - 1));
      }
      case "merge_cells" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, "row", KEY_COLUMN, "rowCount", "columnCount");
        merge(input);
      }
      case "split_cell" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_CELL_ID);
        split(required(text(input, KEY_CELL_ID)));
      }
      case "set_header" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, "cellIds", KEY_HEADER);
        boolean header = flag(input, KEY_HEADER, true);
        for (String id : ids(input, "cellIds")) {
          Cell cell = required(id);
          cell.node =
              TiptapNodes.node(
                  header ? "tableHeader" : "tableCell",
                  TiptapNodes.attributes(cell.node),
                  null,
                  cell.node.content(),
                  cell.node.marks());
        }
      }
      case "set_column_width" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_COLUMN, "width");
        int column = integer(input, KEY_COLUMN, -1, 0, widths.size() - 1);
        if (column < 0) throw error(KEY_TABLE_RANGE_INVALID, "/column", "必须指定当前列索引。");
        widths.set(column, integer(input, "width", 0, 0, 10000));
      }
      case "set_cell_alignment" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_CELL_ID, KEY_ALIGN);
        Cell cell = required(text(input, KEY_CELL_ID));
        var attrs = StructureEdits.attrs(cell.node);
        attrs.put(KEY_ALIGN, text(input, KEY_ALIGN));
        cell.node =
            TiptapNodes.node(cell.node.type(), attrs, null, cell.node.content(), cell.node.marks());
      }
      case "set_cell_content" -> {
        fields(input, KEY_BLOCK_ID, KEY_ACTION, KEY_CELL_ID, "content");
        if (replacement == null) throw error("INVALID_ARGUMENT", "/content", "必须提供原生子内容。");
        Cell cell = required(text(input, KEY_CELL_ID));
        cell.node =
            TiptapNodes.node(
                cell.node.type(),
                TiptapNodes.attributes(cell.node),
                null,
                replacement,
                cell.node.marks());
      }
      default -> throw error("UNSUPPORTED_ACTION", "/action", "未知表格语义动作。");
    }
    return new ContentEditOperation.Replace(table.blockId(), build());
  }

  private void insertRow(int index, boolean header) {
    if (rows.size() >= 100) throw error(KEY_TABLE_DIMENSIONS_INVALID, KEY_PATH_INDEX, "表格最多100行。");
    for (Cell cell : cells) {
      if (cell.row < index && cell.row + cell.height > index) cell.height++;
      else if (cell.row >= index) cell.row++;
    }
    rows.add(index, ids.get());
    for (int c = 0; c < widths.size(); c++)
      if (covering(index, c) == null) cells.add(blank(index, c, header));
  }

  private void insertColumn(int index, boolean header) {
    if (widths.size() >= 100)
      throw error(KEY_TABLE_DIMENSIONS_INVALID, KEY_PATH_INDEX, "表格最多100列。");
    for (Cell cell : cells) {
      if (cell.column < index && cell.column + cell.width > index) cell.width++;
      else if (cell.column >= index) cell.column++;
    }
    widths.add(index, 0);
    for (int r = 0; r < rows.size(); r++)
      if (covering(r, index) == null) cells.add(blank(r, index, header));
  }

  private void deleteRow(int index) {
    if (rows.size() == 1 || index < 0)
      throw error(KEY_TABLE_DIMENSIONS_INVALID, KEY_PATH_INDEX, "不能隐式删除整表或省略要删除的行。");
    cells.removeIf(cell -> cell.row == index && cell.height == 1);
    for (Cell cell : cells) {
      if (cell.row <= index && cell.row + cell.height > index) cell.height--;
      else if (cell.row > index) cell.row--;
    }
    rows.remove(index);
  }

  private void deleteColumn(int index) {
    if (widths.size() == 1 || index < 0)
      throw error(KEY_TABLE_DIMENSIONS_INVALID, KEY_PATH_INDEX, "不能隐式删除整表或省略要删除的列。");
    cells.removeIf(cell -> cell.column == index && cell.width == 1);
    for (Cell cell : cells) {
      if (cell.column <= index && cell.column + cell.width > index) cell.width--;
      else if (cell.column > index) cell.column--;
    }
    widths.remove(index);
  }

  private void merge(Map<String, Object> input) {
    int row = integer(input, "row", -1, 0, rows.size() - 1),
        column = integer(input, KEY_COLUMN, -1, 0, widths.size() - 1);
    int height = integer(input, "rowCount", 1, 1, 100),
        width = integer(input, "columnCount", 1, 1, 100);
    if (row < 0 || column < 0 || row + height > rows.size() || column + width > widths.size())
      throw error(KEY_TABLE_RANGE_INVALID, "/row", "合并范围必须是当前网格内的完整矩形。");
    List<Cell> selected = new ArrayList<>();
    for (Cell cell : cells) {
      boolean overlap =
          cell.row < row + height
              && cell.row + cell.height > row
              && cell.column < column + width
              && cell.column + cell.width > column;
      if (!overlap) continue;
      if (cell.row < row
          || cell.column < column
          || cell.row + cell.height > row + height
          || cell.column + cell.width > column + width)
        throw error(KEY_TABLE_RANGE_INVALID, "/row", "矩形边界不能截断已有合并格。");
      selected.add(cell);
    }
    selected.sort(Comparator.comparingInt((Cell c) -> c.row).thenComparingInt(c -> c.column));
    Cell first = selected.getFirst();
    List<EditorNode> content = new ArrayList<>();
    selected.forEach(cell -> content.addAll(cell.node.children()));
    first.node =
        TiptapNodes.node(
            first.node.type(),
            TiptapNodes.attributes(first.node),
            null,
            content,
            first.node.marks());
    first.height = height;
    first.width = width;
    cells.removeIf(cell -> cell != first && selected.contains(cell));
  }

  private void split(Cell cell) {
    if (cell.height == 1 && cell.width == 1)
      throw error("TABLE_SPLIT_INVALID", "/cellId", "目标不是合并格。");
    for (int r = cell.row; r < cell.row + cell.height; r++)
      for (int c = cell.column; c < cell.column + cell.width; c++)
        if (r != cell.row || c != cell.column)
          cells.add(blank(r, c, cell.node.type() == EditorNodeType.TABLE_HEADER));
    cell.height = 1;
    cell.width = 1;
  }

  private EditorNode build() {
    List<EditorNode> result = new ArrayList<>();
    for (int r = 0; r < rows.size(); r++) {
      int row = r;
      List<EditorNode> content =
          cells.stream()
              .filter(cell -> cell.row == row)
              .sorted(Comparator.comparingInt(cell -> cell.column))
              .map(this::materialize)
              .toList();
      var original = originalRows.get(rows.get(r));
      result.add(
          TiptapNodes.node(
              "tableRow",
              Map.of(KEY_BLOCK_ID, rows.get(r)),
              null,
              content,
              original == null ? null : original.marks()));
    }
    return TiptapNodes.node(
        table.type(), TiptapNodes.attributes(table), null, result, table.marks());
  }

  private EditorNode materialize(Cell cell) {
    Map<String, Object> attrs = StructureEdits.attrs(cell.node);
    if (cell.height != 1 || attrs.containsKey("rowspan")) attrs.put("rowspan", cell.height);
    if (cell.width != 1 || attrs.containsKey("colspan")) attrs.put("colspan", cell.width);
    List<Integer> declared = new ArrayList<>(widths.subList(cell.column, cell.column + cell.width));
    if (attrs.get("colwidth") != null || declared.stream().anyMatch(value -> value > 0))
      attrs.put("colwidth", declared);
    return TiptapNodes.node(cell.node.type(), attrs, null, cell.node.content(), cell.node.marks());
  }

  private Cell blank(int row, int column, boolean header) {
    var paragraph = new ParagraphNode(ids.get(), List.of());
    var node =
        TiptapNodes.node(
            header ? "tableHeader" : "tableCell",
            Map.of(KEY_BLOCK_ID, ids.get()),
            null,
            List.of(paragraph),
            null);
    return new Cell(node, row, column, 1, 1);
  }

  private Cell covering(int row, int column) {
    for (Cell cell : cells)
      if (row >= cell.row
          && row < cell.row + cell.height
          && column >= cell.column
          && column < cell.column + cell.width) return cell;
    return null;
  }

  private Cell required(String id) {
    return cells.stream()
        .filter(cell -> cell.node.blockId().equals(id))
        .findFirst()
        .orElseThrow(() -> error("BLOCK_NOT_FOUND", "/cellId", "当前表格没有该单元格。"));
  }

  /**
   * 单次网格变换的有界几何；原生子树仍不可变。
   */
  private static final class Cell {
    /**
     * 保留的单元格及其全部原生子内容。
     */
    private EditorNode node;

    /**
     * 起始行。
     */
    private int row;

    /**
     * 起始列。
     */
    private int column;

    /**
     * 当前纵跨度。
     */
    private int height;

    /**
     * 当前横跨度。
     */
    private int width;

    private Cell(EditorNode node, int row, int column, int height, int width) {
      this.node = node;
      this.row = row;
      this.column = column;
      this.height = height;
      this.width = width;
    }
  }
}
