package com.donts.backend.knowledge.application.contentdraft.semantic;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 块级语义编辑操作类型，编译后转为正式原生正文变更操作。
 */
@Getter
@RequiredArgsConstructor
public enum SemanticOperationType {
  /**
   * 按文本匹配修改行内样式。
   */
  FORMAT_TEXT("format_text", "按文本匹配修改行内样式"),

  /**
   * 转换单块结构类型。
   */
  CONVERT_BLOCK("convert_block", "转换单块结构类型"),

  /**
   * 将连续同父级块包裹入容器。
   */
  WRAP_BLOCKS("wrap_blocks", "将连续块包裹入容器"),

  /**
   * 拆解容器并提升内部块。
   */
  UNWRAP_BLOCK("unwrap_block", "拆解容器并提升内部块"),

  /**
   * 语义化编辑列表结构与列表项。
   */
  EDIT_LIST("edit_list", "语义化编辑列表结构与列表项"),

  /**
   * 语义化调整分栏比例与列映射。
   */
  EDIT_COLUMNS("edit_columns", "语义化调整分栏比例与列映射"),

  /**
   * 语义化编辑表格行列与单元格。
   */
  EDIT_TABLE("edit_table", "语义化编辑表格行列与单元格");

  /**
   * 稳定语义操作协议编码。
   */
  private final String code;

  /**
   * 中文操作说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找语义操作类型。
   *
   * @param code 语义操作编码
   * @return 匹配的枚举项
   */
  public static Optional<SemanticOperationType> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (SemanticOperationType type : values()) {
      if (type.code.equals(code)) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }

  /**
   * 返回全部语义操作编码列表。
   *
   * @return 全部语义操作编码
   */
  public static List<String> codes() {
    return Arrays.stream(values()).map(SemanticOperationType::getCode).toList();
  }
}
