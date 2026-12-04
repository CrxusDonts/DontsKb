package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/** 一篇文章在当前任务目标内的编辑顺序。label 描述本次变更，next 记录剩余工作。
 * @param ordinal 本文档在当前目标的连续段号
 * @param label 本次改动的位置和内容
 * @param next 后续要做的改动；最后一段为空
 */
public record EditSegment(int ordinal, String label, String next) {
  public EditSegment {
    label = checked(label);
    next = next == null ? null : checked(next);
    if (ordinal < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String checked(String value) {
    if (value == null
        || value.isBlank()
        || value.codePointCount(0, value.length()) > 160
        || value.codePoints().anyMatch(Character::isISOControl)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.strip();
  }
}
