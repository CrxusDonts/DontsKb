package com.donts.backend.knowledge.application.contentdraft.semantic;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * {@link SemanticOperationType#EDIT_COLUMNS} 支持的子动作类型。
 */
@Getter
@RequiredArgsConstructor
public enum ColumnsEditAction {
  /**
   * 调整现有分栏宽度比例。
   */
  SET_RATIOS("set_ratios", "调整现有分栏宽度比例"),

  /**
   * 重划列数并显式归并各列内容。
   */
  REPARTITION("repartition", "重划列数并显式归并列内容");

  /**
   * 稳定动作编码。
   */
  private final String code;

  /**
   * 中文动作说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找分栏子动作。
   *
   * @param code 动作编码
   * @return 匹配的枚举项
   */
  public static Optional<ColumnsEditAction> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (ColumnsEditAction action : values()) {
      if (action.code.equals(code)) {
        return Optional.of(action);
      }
    }
    return Optional.empty();
  }

  /**
   * 返回全部分栏编辑子动作编码列表。
   *
   * @return 全部动作编码
   */
  public static List<String> codes() {
    return Arrays.stream(values()).map(ColumnsEditAction::getCode).toList();
  }
}
