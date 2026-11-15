package com.donts.backend.knowledge.api.draft;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 草稿准备、能力输入与语义编辑编译产生的结构化诊断编码。
 */
@Getter
@RequiredArgsConstructor
public enum DraftIssueCode {
  /**
   * 输入参数类型、范围或结构不合法。
   */
  INVALID_ARGUMENT("INVALID_ARGUMENT", "输入参数类型、范围或结构不合法"),

  /**
   * 包含协议未声明的未知字段。
   */
  UNKNOWN_FIELD("UNKNOWN_FIELD", "包含协议未声明的未知字段"),

  /**
   * 输入正文或操作载荷超出预算上限。
   */
  PAYLOAD_TOO_LARGE("PAYLOAD_TOO_LARGE", "输入正文或操作载荷超出预算上限"),

  /**
   * 正文内容违反编辑器节点或预算规则。
   */
  CONTENT_INVALID("CONTENT_INVALID", "正文内容违反编辑器节点或预算规则"),

  /**
   * 不支持的草稿正文格式。
   */
  UNSUPPORTED_FORMAT("UNSUPPORTED_FORMAT", "不支持的草稿正文格式"),

  /**
   * 执行块级变更前缺少目标修订读取凭据。
   */
  READ_REQUIRED("READ_REQUIRED", "执行块级变更前缺少目标修订读取凭据"),

  /**
   * 包含不受支持的编辑器节点类型。
   */
  UNSUPPORTED_NODE("UNSUPPORTED_NODE", "包含不受支持的编辑器节点类型"),

  /**
   * 行内样式类型或样式属性不合法。
   */
  MARK_INVALID("MARK_INVALID", "行内样式类型或样式属性不合法"),

  /**
   * 分栏宽度比例总和必须等于 100。
   */
  COLUMN_RATIOS_SUM_INVALID("COLUMN_RATIOS_SUM_INVALID", "分栏宽度比例总和必须等于100"),

  /**
   * 标题层级超出允许范围。
   */
  HEADING_LEVEL_INVALID("HEADING_LEVEL_INVALID", "标题层级超出允许范围"),

  /**
   * 单次草稿操作数量或展开后步数超出上限。
   */
  OPERATION_BUDGET_EXHAUSTED("OPERATION_BUDGET_EXHAUSTED", "单次草稿操作数量或展开后步数超出上限"),

  /**
   * 编辑后文档整体结构不合法。
   */
  CONTENT_STRUCTURE_INVALID("CONTENT_STRUCTURE_INVALID", "编辑后文档整体结构不合法"),

  /**
   * 不支持的语义编辑操作类型。
   */
  UNSUPPORTED_OPERATION("UNSUPPORTED_OPERATION", "不支持的语义编辑操作类型"),

  /**
   * 不支持的语义编辑子动作。
   */
  UNSUPPORTED_ACTION("UNSUPPORTED_ACTION", "不支持的语义编辑子动作"),

  /**
   * 指定的目标块或子项不存在。
   */
  BLOCK_NOT_FOUND("BLOCK_NOT_FOUND", "指定的目标块或子项不存在"),

  /**
   * 目标块不支持行内文本样式编辑。
   */
  FORMAT_CONTAINER_INVALID("FORMAT_CONTAINER_INVALID", "目标块不支持行内文本样式编辑"),

  /**
   * 目标文本实际匹配次数与预期不一致。
   */
  TEXT_MATCH_MISMATCH("TEXT_MATCH_MISMATCH", "目标文本实际匹配次数与预期不一致"),

  /**
   * 同一请求中新增与移除的行内样式冲突。
   */
  FORMAT_CONFLICT("FORMAT_CONFLICT", "同一请求中新增与移除的行内样式冲突"),

  /**
   * 目标块无法转换为指定块类型。
   */
  BLOCK_CONVERSION_INVALID("BLOCK_CONVERSION_INVALID", "目标块无法转换为指定块类型"),

  /**
   * 选中的块集合不满足连续同父级包裹条件。
   */
  BLOCK_SELECTION_INVALID("BLOCK_SELECTION_INVALID", "选中的块集合不满足连续同父级包裹条件"),

  /**
   * 不支持的容器包裹目标类型。
   */
  UNSUPPORTED_WRAPPER("UNSUPPORTED_WRAPPER", "不支持的容器包裹目标类型"),

  /**
   * 列表转换或包裹的源块内容不合法。
   */
  LIST_CONTENT_INVALID("LIST_CONTENT_INVALID", "列表转换或包裹的源块内容不合法"),

  /**
   * 目标块不是分栏容器。
   */
  COLUMN_TARGET_INVALID("COLUMN_TARGET_INVALID", "目标块不是分栏容器"),

  /**
   * 减少分栏数量时必须显式提供内容归并映射。
   */
  COLUMNS_CONTENT_MAPPING_REQUIRED("COLUMNS_CONTENT_MAPPING_REQUIRED", "减少分栏数量时必须显式提供内容归并映射"),

  /**
   * 分栏数量超出允许范围。
   */
  COLUMN_COUNT_INVALID("COLUMN_COUNT_INVALID", "分栏数量超出允许范围"),

  /**
   * 分栏比例项数与分栏列数不一致。
   */
  COLUMN_RATIOS_COUNT_INVALID("COLUMN_RATIOS_COUNT_INVALID", "分栏比例项数与分栏列数不一致"),

  /**
   * 目标块不是列表容器。
   */
  LIST_TARGET_INVALID("LIST_TARGET_INVALID", "目标块不是列表容器"),

  /**
   * 不支持的目标列表类型。
   */
  LIST_KIND_INVALID("LIST_KIND_INVALID", "不支持的目标列表类型"),

  /**
   * 不允许删除列表最后一个列表项而产生空列表。
   */
  LIST_EMPTY("LIST_EMPTY", "不允许删除列表最后一个列表项而产生空列表"),

  /**
   * 列表项缺少前序同级项或嵌套层级超限无法缩进。
   */
  LIST_INDENT_INVALID("LIST_INDENT_INVALID", "列表项缺少前序同级项或嵌套层级超限无法缩进"),

  /**
   * 顶层列表项无法继续提升层级。
   */
  LIST_OUTDENT_INVALID("LIST_OUTDENT_INVALID", "顶层列表项无法继续提升层级"),

  /**
   * 目标块不是表格容器。
   */
  TABLE_TARGET_INVALID("TABLE_TARGET_INVALID", "目标块不是表格容器"),

  /**
   * 表格行列索引、单元格标识或合并矩形范围无效。
   */
  TABLE_RANGE_INVALID("TABLE_RANGE_INVALID", "表格行列索引、单元格标识或合并矩形范围无效"),

  /**
   * 表格行列规模超出上限或删除后产生空表。
   */
  TABLE_DIMENSIONS_INVALID("TABLE_DIMENSIONS_INVALID", "表格行列规模超出上限或删除后产生空表"),

  /**
   * 目标单元格未处于合并状态无法拆分。
   */
  TABLE_SPLIT_INVALID("TABLE_SPLIT_INVALID", "目标单元格未处于合并状态无法拆分");

  /**
   * 结构化诊断错误码。
   */
  private final String code;

  /**
   * 中文错误说明。
   */
  private final String desc;
}
