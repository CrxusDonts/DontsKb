package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;

/** 每个操作声明自己的字段。模型看到的分支与调用前的校验使用同一份定义。 */
final class DocumentOperationSchema {
  /** 目标块。 */
  private static final String BLOCK = "blockId";

  /** 批量删除目标。 */
  private static final String IDS = "blockIds";

  /** 操作类型。 */
  private static final String TYPE = "type";

  /** 表格动作。 */
  private static final String ACTION = "action";

  /** 表格操作类型。 */
  private static final String TABLE = "edit_table";

  /** 内联正文。 */
  private static final String MARKDOWN = "markdown";

  /** 沙箱正文路径。 */
  private static final String PATH = "sandboxPath";

  /** 替换原文。 */
  private static final String OLD = "oldText";

  /** 替换后的文字。 */
  private static final String NEW = "newText";

  /** 父容器。 */
  private static final String PARENT = "parentBlockId";

  /** 后插锚点。 */
  private static final String AFTER = "afterBlockId";

  /** 前插锚点。 */
  private static final String BEFORE = "beforeBlockId";

  /** 单次编辑操作上限。 */
  private static final int MAX_OPERATIONS = 64;

  /** 后插操作。 */
  private static final String INSERT_AFTER = "insert_after";

  /** 文末追加标志。 */
  private static final String APPEND = "appendToEnd";

  /** 删块操作。 */
  private static final String DELETE = "delete_block";

  /** 起始行。 */
  private static final String ROW = "row";

  /** 起始列。 */
  private static final String COLUMN = "column";

  /** 行列索引。 */
  private static final String INDEX = "index";

  /** 表头标志。 */
  private static final String HEADER = "header";

  /** 合并行数。 */
  private static final String ROW_COUNT = "rowCount";

  /** 合并列数。 */
  private static final String COLUMN_COUNT = "columnCount";

  /** 目标单元格。 */
  private static final String CELL = "cellId";

  /** 批量单元格。 */
  private static final String CELL_IDS = "cellIds";

  /** 列宽。 */
  private static final String WIDTH = "width";

  /** 单元格子节点。 */
  private static final String CONTENT = "content";

  /** 每种编辑操作只发布一次字段定义，参数组合与实际解码共用。 */
  private final Map<String, List<Variant>> operations = new LinkedHashMap<>();

  DocumentOperationSchema(boolean sandbox) {
    add("replace_text", null, List.of(OLD, NEW), List.of(BLOCK));
    for (String source : sandbox ? List.of(MARKDOWN, PATH) : List.of(MARKDOWN)) {
      add("replace_block", null, List.of(BLOCK, source), List.of());
      add(INSERT_AFTER, null, List.of(AFTER, source), List.of());
      add("insert_before", null, List.of(BEFORE, source), List.of());
      add(INSERT_AFTER, null, List.of(APPEND, source), List.of());
      // 显式传入父块可追加到容器末尾。
      add(INSERT_AFTER, null, List.of(PARENT, source), List.of());
    }
    add(DELETE, null, List.of(BLOCK), List.of());
    add(DELETE, null, List.of(IDS), List.of());
    for (String axis : List.of(ROW, COLUMN)) {
      add(TABLE, "insert_" + axis, List.of(BLOCK), List.of(INDEX, HEADER));
      add(TABLE, "delete_" + axis, List.of(BLOCK, INDEX), List.of());
    }
    table("merge_cells", ROW, COLUMN, ROW_COUNT, COLUMN_COUNT);
    table("split_cell", CELL);
    table("set_header", CELL_IDS, HEADER);
    table("set_column_width", COLUMN, WIDTH);
    table("set_cell_alignment", CELL, "align");
    table("set_cell_content", CELL, CONTENT);
  }

  private void table(String action, String... fields) {
    List<String> required = new ArrayList<>(List.of(BLOCK));
    required.addAll(List.of(fields));
    add(TABLE, action, required, List.of());
  }

  private void add(String type, String action, List<String> required, List<String> optional) {
    operations
        .computeIfAbsent(type, ignored -> new ArrayList<>())
        .add(new Variant(action, required, optional));
  }

  Map<String, Object> schema() {
    List<Map<String, Object>> branches = new ArrayList<>();
    operations.forEach((type, variants) -> branches.add(branch(type, variants)));
    return ToolSchemas.arrayRange(Map.of("anyOf", branches), 0, MAX_OPERATIONS);
  }

  private static Map<String, Object> branch(String type, List<Variant> variants) {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(TYPE, ToolSchemas.stringEnum(List.of(type)));
    List<String> required = new ArrayList<>(List.of(TYPE));
    boolean table = TABLE.equals(type);
    if (table) {
      fields.put(ACTION, ToolSchemas.stringEnum(variants.stream().map(Variant::action).toList()));
      required.add(ACTION);
    }
    // 共用字段交给 JSON Schema，互斥参数组由动作签名说明，调用时精确匹配。
    List<String> common = new ArrayList<>(variants.getFirst().required());
    StringJoiner signatures = new StringJoiner("；", "选一组参数，? 表示可选。", "");
    for (Variant variant : variants) {
      common.retainAll(variant.required());
      variant.required().forEach(key -> fields.putIfAbsent(key, field(key)));
      variant.optional().forEach(key -> fields.putIfAbsent(key, field(key)));
      signatures.add(variant.signature());
    }
    required.addAll(common);
    Map<String, Object> schema = ToolSchemas.object(fields, required);
    return variants.size() == 1 ? schema : ToolSchemas.described(schema, signatures.toString());
  }

  List<DocumentEditOp> parse(Object raw, boolean hasTitle) {
    if (!(raw instanceof List<?> list)
        || (!hasTitle && list.isEmpty())
        || list.size() > MAX_OPERATIONS) {
      throw new IllegalArgumentException("operations 须为 1–64 项数组，仅改标题时传 []。");
    }
    List<DocumentEditOp> result = new ArrayList<>(list.size());
    for (int i = 0; i < list.size(); i++) {
      try {
        result.add(parseOperation(list.get(i)));
      } catch (IllegalArgumentException invalid) {
        throw new IllegalArgumentException(
            "operations[" + i + "] " + invalid.getMessage(), invalid);
      }
    }
    return List.copyOf(result);
  }

  @SuppressWarnings("unchecked")
  private DocumentEditOp parseOperation(Object raw) {
    if (!(raw instanceof Map<?, ?> map) || !(map.get(TYPE) instanceof String type)) {
      throw new IllegalArgumentException("操作须为包含 type 的对象。");
    }
    Map<String, Object> op = (Map<String, Object>) map;
    List<Variant> matches =
        operations.getOrDefault(type, List.of()).stream()
            .filter(v -> v.action() == null || v.action().equals(op.get(ACTION)))
            .toList();
    if (matches.isEmpty()) {
      throw new IllegalArgumentException("不支持的 type 或表格 action，请核对工具定义。");
    }
    if (matches.stream().noneMatch(v -> v.accepts(op.keySet()))) {
      throw new IllegalArgumentException(
          "缺少必填字段或含多余字段，请按以下组合传参：" + matches.stream().map(Variant::signature).toList());
    }
    for (String key : op.keySet()) {
      validateField(key, op);
    }
    String block = (String) op.get(BLOCK);
    String markdown = (String) op.get(MARKDOWN);
    String path = (String) op.get(PATH);
    String parent = (String) op.get(PARENT);
    return switch (type) {
      case "replace_text" ->
          new DocumentEditOp.ReplaceText(block, (String) op.get(OLD), (String) op.get(NEW));
      case "replace_block" -> new DocumentEditOp.ReplaceBlock(block, markdown, path);
      case INSERT_AFTER ->
          new DocumentEditOp.InsertAfter((String) op.get(AFTER), parent, markdown, path);
      case "insert_before" ->
          new DocumentEditOp.InsertBefore((String) op.get(BEFORE), parent, markdown, path);
      case DELETE ->
          new DocumentEditOp.DeleteBlock(
              block == null ? (List<String>) op.get(IDS) : List.of(block));
      case TABLE -> new DocumentEditOp.EditTable(block, op);
      default -> throw new IllegalArgumentException("未知编辑操作。");
    };
  }

  private static Map<String, Object> field(String key) {
    return switch (key) {
      case IDS, CELL_IDS -> ToolSchemas.arrayRange(ToolSchemas.string(), 1, 64);
      case CONTENT -> ToolSchemas.arrayRange(ToolSchemas.openObject(), 1, 64);
      case HEADER -> ToolSchemas.bool();
      case APPEND -> Map.of("type", "boolean", "enum", List.of(true));
      case INDEX, COLUMN, ROW, WIDTH -> ToolSchemas.integerMin(0);
      case ROW_COUNT, COLUMN_COUNT -> ToolSchemas.integerMin(1);
      case NEW -> ToolSchemas.described(ToolSchemas.string(), "必填，仅明确删除匹配文字时传空字符串");
      default -> ToolSchemas.string();
    };
  }

  private static void validateField(String key, Map<String, Object> op) {
    Object value = op.get(key);
    boolean valid =
        switch (key) {
          case IDS, CELL_IDS, CONTENT ->
              value instanceof List<?> list
                  && !list.isEmpty()
                  && list.size() <= 64
                  && list.stream()
                      .allMatch(
                          v ->
                              CONTENT.equals(key)
                                  ? v instanceof Map<?, ?>
                                  : v instanceof String id && !id.isBlank());
          case HEADER -> value instanceof Boolean;
          case APPEND -> Boolean.TRUE.equals(value);
          case INDEX, COLUMN, ROW, WIDTH, ROW_COUNT, COLUMN_COUNT -> {
            int min = ROW_COUNT.equals(key) || COLUMN_COUNT.equals(key) ? 1 : 0;
            ToolInputSchema.integer(op, key, min, min, Integer.MAX_VALUE);
            yield true;
          }
          case NEW -> value instanceof String;
          case OLD -> value instanceof String s && !s.isEmpty();
          default -> value instanceof String s && !s.isBlank();
        };
    if (!valid) {
      throw new IllegalArgumentException(key + " 类型或取值不符合工具定义。");
    }
  }

  /** 由操作类型、表格动作及字段集合选出唯一参数组合。
   * @param action 表格动作，非表格操作为空
   * @param required 必须提供的参数
   * @param optional 可以省略的参数
   */
  private record Variant(String action, List<String> required, List<String> optional) {
    boolean accepts(Set<String> keys) {
      return keys.containsAll(required)
          && keys.stream()
              .allMatch(
                  k ->
                      TYPE.equals(k)
                          || (action != null && ACTION.equals(k))
                          || required.contains(k)
                          || optional.contains(k));
    }

    String signature() {
      return ToolSchemas.signature(action == null ? "" : action, required, optional);
    }
  }
}
