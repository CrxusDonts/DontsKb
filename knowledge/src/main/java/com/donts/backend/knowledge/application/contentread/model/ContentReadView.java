package com.donts.backend.knowledge.application.contentread.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 文档正文分页投影读取视图。
 */
@Getter
@RequiredArgsConstructor
public enum ContentReadView {
  /**
   * 纯文本分页投影视图。
   */
  TEXT("text", "纯文本分页投影视图"),

  /**
   * Markdown 分页渲染视图。
   */
  MARKDOWN("markdown", "Markdown分页渲染视图"),

  /**
   * 块结构大纲视图。
   */
  OUTLINE("outline", "块结构大纲视图");

  /**
   * 稳定查询与游标视图编码。
   */
  @JsonValue private final String code;

  /**
   * 中文视图说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析正文读取视图，空值或未知视图拒绝请求。
   *
   * @param code 视图编码
   * @return 对应的读取视图枚举
   */
  @JsonCreator
  public static ContentReadView fromCode(String code) {
    for (ContentReadView view : values()) {
      if (view.code.equals(code)) {
        return view;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
