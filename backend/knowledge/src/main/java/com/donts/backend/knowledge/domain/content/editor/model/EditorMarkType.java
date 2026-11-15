package com.donts.backend.knowledge.domain.content.editor.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 原生编辑器行内文字样式的明确类型；协议边界使用稳定 Tiptap 编码。
 */
@Getter
@RequiredArgsConstructor
public enum EditorMarkType {
  /**
   * 粗体样式。
   */
  BOLD("bold", "粗体样式"),

  /**
   * 斜体样式。
   */
  ITALIC("italic", "斜体样式"),

  /**
   * 删除线样式。
   */
  STRIKE("strike", "删除线样式"),

  /**
   * 下划线样式。
   */
  UNDERLINE("underline", "下划线样式"),

  /**
   * 行内代码样式。
   */
  CODE("code", "行内代码样式"),

  /**
   * 超链接样式。
   */
  LINK("link", "超链接样式"),

  /**
   * 高亮背景样式。
   */
  HIGHLIGHT("highlight", "高亮背景样式"),

  /**
   * 文字颜色样式。
   */
  TEXT_COLOR("textColor", "文字颜色样式");

  /**
   * 与原生 Tiptap mark type 字段一致的稳定编码。
   */
  private final String code;

  /**
   * 样式类型的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找行内样式枚举，不抛异常供诊断校验复用。
   *
   * @param code 行内样式编码
   * @return 对应的样式枚举（未命中时为空）
   */
  public static Optional<EditorMarkType> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (EditorMarkType type : values()) {
      if (type.code.equals(code)) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }

  /**
   * 按稳定编码解析行内样式类型，空值和未知编码均拒绝。
   *
   * @param code 行内样式编码
   * @return 对应的样式枚举
   */
  public static EditorMarkType fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /**
   * 按声明顺序返回全部行内样式稳定编码列表。
   *
   * @return 全部行内样式编码列表
   */
  public static List<String> codes() {
    return Arrays.stream(values()).map(EditorMarkType::getCode).toList();
  }
}
