package com.donts.backend.knowledge.application.contentdraft.semantic;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * {@link SemanticOperationType#EDIT_LIST} 支持的子动作类型。
 */
@Getter
@RequiredArgsConstructor
public enum ListEditAction {
  /**
   * 转换列表种类。
   */
  CONVERT("convert", "转换列表种类"),

  /**
   * 插入列表项。
   */
  INSERT_ITEM("insert_item", "插入列表项"),

  /**
   * 删除列表项。
   */
  DELETE_ITEM("delete_item", "删除列表项"),

  /**
   * 缩进列表项为前序同级项的子项。
   */
  INDENT_ITEM("indent_item", "缩进列表项为子项"),

  /**
   * 提升子列表项层级。
   */
  OUTDENT_ITEM("outdent_item", "提升子列表项层级"),

  /**
   * 设置任务项勾选状态。
   */
  SET_CHECKED("set_checked", "设置任务项勾选状态"),

  /**
   * 设置有序列表起始编号。
   */
  SET_START("set_start", "设置有序列表起始编号");

  /**
   * 稳定动作编码。
   */
  private final String code;

  /**
   * 中文动作说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找列表子动作。
   *
   * @param code 动作编码
   * @return 匹配的枚举项
   */
  public static Optional<ListEditAction> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (ListEditAction action : values()) {
      if (action.code.equals(code)) {
        return Optional.of(action);
      }
    }
    return Optional.empty();
  }

  /**
   * 返回全部列表编辑子动作编码列表。
   *
   * @return 全部动作编码
   */
  public static List<String> codes() {
    return Arrays.stream(values()).map(ListEditAction::getCode).toList();
  }
}
