package com.donts.backend.agent.application.content.dto;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 文档、候选及作品检查工具使用的视图模式。
 */
@Getter
@RequiredArgsConstructor
public enum InspectionView {
  /**
   * 摘要视图。
   */
  SUMMARY("summary", "摘要视图"),

  /**
   * 原生树视图。
   */
  NATIVE("native", "原生树视图"),

  /**
   * 块大纲分页视图。
   */
  OUTLINE("outline", "块大纲分页视图"),

  /**
   * 完整源码分页视图。
   */
  SOURCE("source", "完整源码分页视图"),

  /** 实际渲染图片。 */
  PREVIEW("preview", "渲染图片视图");

  /**
   * 全量视图编码列表。
   */
  public static final List<String> CODES =
      Arrays.stream(values()).map(InspectionView::getCode).toList();

  /**
   * 稳定视图参数编码。
   */
  private final String code;

  /**
   * 视图模式的中文说明。
   */
  private final String desc;

  /**
   * 按编码查找视图模式。
   *
   * @param code 视图编码
   * @return 匹配的视图枚举
   */
  public static Optional<InspectionView> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (InspectionView view : values()) {
      if (view.code.equals(code)) {
        return Optional.of(view);
      }
    }
    return Optional.empty();
  }
}
