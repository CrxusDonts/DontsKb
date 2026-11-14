package com.donts.backend.knowledge.application.contentdraft.semantic;

import static com.donts.backend.knowledge.application.contentdraft.semantic.SemanticInput.*;

import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.DraftIssueCode;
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
   * 表格语义动作判别字段名。
   */
  private static final String ACTION_FIELD = "action";

  /**
   * 目标行或列索引字段名。
   */
  private static final String INDEX_FIELD = "index";

  /**
   * 是否设为表头单元格的布尔字段名。
   */
  private static final String HEADER_FIELD = "header";

  /**
   * 目标列索引字段名。
   */
  private static final String COLUMN_FIELD = "column";

  /**
   * 目标单元格标识字段名。
   */
  private static final String CELL_ID_FIELD = "cellId";

  /**
   * 批量目标单元格标识列表字段名。
   */
  private static final String CELL_IDS_FIELD = "cellIds";

  /**
   * 合并起点的行索引字段名。
   */
  private static final String ROW_FIELD = "row";

  /**
   * 合并区域的跨行数字段名。
   */
  private static final String ROW_COUNT_FIELD = "rowCount";

  /**
   * 合并区域的跨列数字段名。
   */
  private static final String COLUMN_COUNT_FIELD = "columnCount";

  /**
   * 列宽数值字段名。
   */
  private static final String WIDTH_FIELD = "width";

  /**
   * 块标识输入路径。
   */
  private static final String BLOCK_ID_PATH = "/blockId";

  /**
   * 索引字段输入路径。
   */
  private static final String INDEX_PATH = "/index";

  /**
   * 起始行输入路径。
   */
  private static final String ROW_PATH = "/row";

  /**
   * 起始列输入路径。
   */
  private static final String COLUMN_PATH = "/column";

  /**
   * 单元格标识输入路径。
   */
  private static final String CELL_ID_PATH = "/cellId";

  /**
   * 单元格子内容输入路径。
   */
  private static final String CONTENT_PATH = "/content";

  /**
   * 语义动作输入路径。
   */
  private static final String ACTION_PATH = "/action";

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
    if (table.type() != EditorNodeType.TABLE) {
      throw error(DraftIssueCode.TABLE_TARGET_INVALID, BLOCK_ID_PATH, "目标必须是已读表格。");
    }
    this.table = table;
    this.ids = ids;
    for (int r = 0; r < table.children().size(); r++) {
      EditorNode row = table.children().get(r);
      rows.add(row.blockId());
      originalRows.put(row.blockId(), row);
      int c = 0;
      for (EditorNode child : row.children()) {
        while (covering(r, c) != null) {
          c++;
        }
        CellNode node = (CellNode) child;
        Cell placed = new Cell(child, r, c, node.rowspan(), node.colspan());
        cells.add(placed);
        c += node.colspan();
        while (widths.size() < c) {
          widths.add(0);
        }
        List<Integer> columnWidths = node.attributes().colwidth().value();
        if (columnWidths != null) {
          for (int j = 0; j < node.colspan(); j++) {
            widths.set(placed.column + j, columnWidths.get(j));
          }
        }
      }
    }
  }

  public ContentEditOperation compile(Map<String, Object> input, List<EditorNode> replacement) {
    TableEditAction action =
        TableEditAction.findByCode(text(input, ACTION_FIELD))
            .orElseThrow(() -> error(DraftIssueCode.UNSUPPORTED_ACTION, ACTION_PATH, "未知表格语义动作。"));
    switch (action) {
      case INSERT_ROW -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, INDEX_FIELD, HEADER_FIELD);
        insertRow(
            integer(input, INDEX_FIELD, rows.size(), 0, rows.size()),
            flag(input, HEADER_FIELD, false));
      }
      case INSERT_COLUMN -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, INDEX_FIELD, HEADER_FIELD);
        insertColumn(
            integer(input, INDEX_FIELD, widths.size(), 0, widths.size()),
            flag(input, HEADER_FIELD, false));
      }
      case DELETE_ROW -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, INDEX_FIELD);
        deleteRow(integer(input, INDEX_FIELD, -1, 0, rows.size() - 1));
      }
      case DELETE_COLUMN -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, INDEX_FIELD);
        deleteColumn(integer(input, INDEX_FIELD, -1, 0, widths.size() - 1));
      }
      case MERGE_CELLS -> {
        fields(
            input,
            TiptapAttributes.BLOCK_ID,
            ACTION_FIELD,
            ROW_FIELD,
            COLUMN_FIELD,
            ROW_COUNT_FIELD,
            COLUMN_COUNT_FIELD);
        merge(input);
      }
      case SPLIT_CELL -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, CELL_ID_FIELD);
        split(required(text(input, CELL_ID_FIELD)));
      }
      case SET_HEADER -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, CELL_IDS_FIELD, HEADER_FIELD);
        boolean header = flag(input, HEADER_FIELD, true);
        EditorNodeType cellType = header ? EditorNodeType.TABLE_HEADER : EditorNodeType.TABLE_CELL;
        for (String id : ids(input, CELL_IDS_FIELD)) {
          Cell cell = required(id);
          cell.node =
              TiptapNodes.node(
                  cellType,
                  TiptapNodes.attributes(cell.node),
                  null,
                  cell.node.content(),
                  cell.node.marks());
        }
      }
      case SET_COLUMN_WIDTH -> {
        fields(input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, COLUMN_FIELD, WIDTH_FIELD);
        int column = integer(input, COLUMN_FIELD, -1, 0, widths.size() - 1);
        if (column < 0) {
          throw error(DraftIssueCode.TABLE_RANGE_INVALID, COLUMN_PATH, "必须指定当前列索引。");
        }
        widths.set(column, integer(input, WIDTH_FIELD, 0, 0, 10000));
      }
      case SET_CELL_ALIGNMENT -> {
        fields(
            input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, CELL_ID_FIELD, TiptapAttributes.ALIGN);
        Cell cell = required(text(input, CELL_ID_FIELD));
        Map<String, Object> attrs = StructureEdits.attrs(cell.node);
        attrs.put(TiptapAttributes.ALIGN, text(input, TiptapAttributes.ALIGN));
        cell.node =
            TiptapNodes.node(cell.node.type(), attrs, null, cell.node.content(), cell.node.marks());
      }
      case SET_CELL_CONTENT -> {
        fields(
            input, TiptapAttributes.BLOCK_ID, ACTION_FIELD, CELL_ID_FIELD, TiptapWireKeys.CONTENT);
        if (replacement == null) {
          throw error(DraftIssueCode.INVALID_ARGUMENT, CONTENT_PATH, "必须提供原生子内容。");
        }
        Cell cell = required(text(input, CELL_ID_FIELD));
        cell.node =
            TiptapNodes.node(
                cell.node.type(),
                TiptapNodes.attributes(cell.node),
                null,
                replacement,
                cell.node.marks());
      }
    }
    return new ContentEditOperation.Replace(table.blockId(), build());
  }

  private void insertRow(int index, boolean header) {
    if (rows.size() >= 100) {
      throw error(DraftIssueCode.TABLE_DIMENSIONS_INVALID, INDEX_PATH, "表格最多100行。");
    }
    for (Cell cell : cells) {
      if (cell.row < index && cell.row + cell.height > index) {
        cell.height++;
      } else if (cell.row >= index) {
        cell.row++;
      }
    }
    rows.add(index, ids.get());
    for (int c = 0; c < widths.size(); c++) {
      if (covering(index, c) == null) {
        cells.add(blank(index, c, header));
      }
    }
  }

  private void insertColumn(int index, boolean header) {
    if (widths.size() >= 100) {
      throw error(DraftIssueCode.TABLE_DIMENSIONS_INVALID, INDEX_PATH, "表格最多100列。");
    }
    for (Cell cell : cells) {
      if (cell.column < index && cell.column + cell.width > index) {
        cell.width++;
      } else if (cell.column >= index) {
        cell.column++;
      }
    }
    widths.add(index, 0);
    for (int r = 0; r < rows.size(); r++) {
      if (covering(r, index) == null) {
        cells.add(blank(r, index, header));
      }
    }
  }

  private void deleteRow(int index) {
    if (rows.size() == 1 || index < 0) {
      throw error(DraftIssueCode.TABLE_DIMENSIONS_INVALID, INDEX_PATH, "不能隐式删除整表或省略要删除的行。");
    }
    cells.removeIf(cell -> cell.row == index && cell.height == 1);
    for (Cell cell : cells) {
      if (cell.row <= index && cell.row + cell.height > index) {
        cell.height--;
      } else if (cell.row > index) {
        cell.row--;
      }
    }
    rows.remove(index);
  }

  private void deleteColumn(int index) {
    if (widths.size() == 1 || index < 0) {
      throw error(DraftIssueCode.TABLE_DIMENSIONS_INVALID, INDEX_PATH, "不能隐式删除整表或省略要删除的列。");
    }
    cells.removeIf(cell -> cell.column == index && cell.width == 1);
    for (Cell cell : cells) {
      if (cell.column <= index && cell.column + cell.width > index) {
        cell.width--;
      } else if (cell.column > index) {
        cell.column--;
      }
    }
    widths.remove(index);
  }

  private void merge(Map<String, Object> input) {
    int row = integer(input, ROW_FIELD, -1, 0, rows.size() - 1);
    int column = integer(input, COLUMN_FIELD, -1, 0, widths.size() - 1);
    int height = integer(input, ROW_COUNT_FIELD, 1, 1, 100);
    int width = integer(input, COLUMN_COUNT_FIELD, 1, 1, 100);
    if (row < 0 || column < 0 || row + height > rows.size() || column + width > widths.size()) {
      throw error(DraftIssueCode.TABLE_RANGE_INVALID, ROW_PATH, "合并范围必须是当前网格内的完整矩形。");
    }
    List<Cell> selected = new ArrayList<>();
    for (Cell cell : cells) {
      boolean overlap =
          cell.row < row + height
              && cell.row + cell.height > row
              && cell.column < column + width
              && cell.column + cell.width > column;
      if (!overlap) {
        continue;
      }
      if (cell.row < row
          || cell.column < column
          || cell.row + cell.height > row + height
          || cell.column + cell.width > column + width) {
        throw error(DraftIssueCode.TABLE_RANGE_INVALID, ROW_PATH, "矩形边界不能截断已有合并格。");
      }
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
    if (cell.height == 1 && cell.width == 1) {
      throw error(DraftIssueCode.TABLE_SPLIT_INVALID, CELL_ID_PATH, "目标不是合并格。");
    }
    for (int r = cell.row; r < cell.row + cell.height; r++) {
      for (int c = cell.column; c < cell.column + cell.width; c++) {
        if (r != cell.row || c != cell.column) {
          cells.add(blank(r, c, cell.node.type() == EditorNodeType.TABLE_HEADER));
        }
      }
    }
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
      EditorNode original = originalRows.get(rows.get(r));
      result.add(
          TiptapNodes.node(
              EditorNodeType.TABLE_ROW,
              Map.of(TiptapAttributes.BLOCK_ID, rows.get(r)),
              null,
              content,
              original == null ? null : original.marks()));
    }
    return TiptapNodes.node(
        table.type(), TiptapNodes.attributes(table), null, result, table.marks());
  }

  private EditorNode materialize(Cell cell) {
    Map<String, Object> attrs = StructureEdits.attrs(cell.node);
    if (cell.height != 1 || attrs.containsKey(TiptapAttributes.ROWSPAN)) {
      attrs.put(TiptapAttributes.ROWSPAN, cell.height);
    }
    if (cell.width != 1 || attrs.containsKey(TiptapAttributes.COLSPAN)) {
      attrs.put(TiptapAttributes.COLSPAN, cell.width);
    }
    List<Integer> declared = new ArrayList<>(widths.subList(cell.column, cell.column + cell.width));
    if (attrs.get(TiptapAttributes.COLWIDTH) != null
        || declared.stream().anyMatch(value -> value > 0)) {
      attrs.put(TiptapAttributes.COLWIDTH, declared);
    }
    return TiptapNodes.node(cell.node.type(), attrs, null, cell.node.content(), cell.node.marks());
  }

  private Cell blank(int row, int column, boolean header) {
    ParagraphNode paragraph = new ParagraphNode(ids.get(), List.of());
    EditorNode node =
        TiptapNodes.node(
            header ? EditorNodeType.TABLE_HEADER : EditorNodeType.TABLE_CELL,
            Map.of(TiptapAttributes.BLOCK_ID, ids.get()),
            null,
            List.of(paragraph),
            null);
    return new Cell(node, row, column, 1, 1);
  }

  private Cell covering(int row, int column) {
    for (Cell cell : cells) {
      if (row >= cell.row
          && row < cell.row + cell.height
          && column >= cell.column
          && column < cell.column + cell.width) {
        return cell;
      }
    }
    return null;
  }

  private Cell required(String id) {
    return cells.stream()
        .filter(cell -> cell.node.blockId().equals(id))
        .findFirst()
        .orElseThrow(() -> error(DraftIssueCode.BLOCK_NOT_FOUND, CELL_ID_PATH, "当前表格没有该单元格。"));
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
