package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集标签链接来源：区分用户显式添加与 AI 自动推理。
 */
@Getter
@RequiredArgsConstructor
public enum TagOrigin {
  /**
   * 用户手动创建或添加的标签，AI 刷新绝不会覆盖或删除。
   */
  USER("user", "用户标签"),
  /**
   * AI 理解任务自动生成的标签，重新理解时原子替换。
   */
  AI("ai", "AI 标签");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 来源中文含义。
   */
  private final String desc;

  public static TagOrigin fromCode(String code) {
    for (TagOrigin value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
