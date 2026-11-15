package com.donts.backend.agent.application.content.dto;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 新建文档候选提交的正文输入格式。
 */
@Getter
@RequiredArgsConstructor
public enum CandidateFormat {
  /**
   * Markdown 交换格式。
   */
  MARKDOWN("markdown", "Markdown 交换格式"),

  /**
   * 编辑器原生树格式。
   */
  NATIVE("native", "编辑器原生树格式");

  /**
   * 全量受支持正文格式编码列表。
   */
  public static final List<String> CODES =
      Arrays.stream(values()).map(CandidateFormat::getCode).toList();

  /**
   * 稳定工具协议编码。
   */
  private final String code;

  /**
   * 正文格式的中文说明。
   */
  private final String desc;

  /**
   * 按编码查找候选正文格式。
   *
   * @param code 格式编码
   * @return 匹配的正文格式枚举
   */
  public static Optional<CandidateFormat> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (CandidateFormat format : values()) {
      if (format.code.equals(code)) {
        return Optional.of(format);
      }
    }
    return Optional.empty();
  }
}
