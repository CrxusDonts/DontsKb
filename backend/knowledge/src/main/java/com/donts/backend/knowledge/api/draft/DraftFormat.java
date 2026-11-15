package com.donts.backend.knowledge.api.draft;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 整篇草稿准备入口支持的正文输入格式。
 */
@Getter
@RequiredArgsConstructor
public enum DraftFormat {
  /**
   * CommonMark 文本交换格式。
   */
  MARKDOWN("markdown", "Markdown交换文本格式"),

  /**
   * 原生 Tiptap 文档树格式。
   */
  NATIVE("native", "原生编辑器文档树格式");

  /**
   * 稳定协议编码。
   */
  private final String code;

  /**
   * 中文格式说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找草稿输入格式。
   *
   * @param code 格式编码
   * @return 匹配的格式枚举
   */
  public static Optional<DraftFormat> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (DraftFormat format : values()) {
      if (format.code.equals(code)) {
        return Optional.of(format);
      }
    }
    return Optional.empty();
  }
}
