package com.donts.backend.knowledge.api.edit;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 正式块级编辑操作（{@link ContentEditOperation}）的稳定多态类型编码。
 */
@Getter
@RequiredArgsConstructor
public enum ContentEditOperationType {
  /**
   * 插入顶层或邻接块。
   */
  INSERT_BLOCKS("insert_blocks", "插入顶层或邻接块"),

  /**
   * 替换指定块并保持目标块身份。
   */
  REPLACE_BLOCK("replace_block", "替换指定块"),

  /**
   * 保留容器属性与身份，仅替换子块内容。
   */
  SET_CONTENT("set_content", "替换容器子块内容"),

  /**
   * 按属性补丁更新目标块属性。
   */
  SET_ATTRIBUTES("set_attributes", "更新块属性"),

  /**
   * 按精确匹配次数替换文本块内文字。
   */
  REPLACE_TEXT("replace_text", "按匹配次数替换块内文本"),

  /**
   * 移动连续互不重叠的兄弟块子树。
   */
  MOVE_BLOCKS("move_blocks", "移动连续兄弟块"),

  /**
   * 删除指定块子树。
   */
  DELETE_BLOCKS("delete_blocks", "删除指定块");

  /**
   * 稳定 JSON 多态类型标识。
   */
  private final String code;

  /**
   * 中文操作说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找正式编辑操作类型。
   *
   * @param code 多态类型编码
   * @return 匹配的操作类型枚举
   */
  public static Optional<ContentEditOperationType> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (ContentEditOperationType type : values()) {
      if (type.code.equals(code)) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }

  /**
   * 返回全部正式块级编辑操作编码列表。
   *
   * @return 全部操作类型编码列表
   */
  public static List<String> codes() {
    return Arrays.stream(values()).map(ContentEditOperationType::getCode).toList();
  }
}
