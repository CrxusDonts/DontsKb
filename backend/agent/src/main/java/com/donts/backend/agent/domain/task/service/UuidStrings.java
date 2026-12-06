package com.donts.backend.agent.domain.task.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.UUID;

/** 纯 JDK UUID 字符串校验与规范化辅助，统一抛出 {@link ErrorCode#INVALID_INPUT}。 */
public final class UuidStrings {
  private UuidStrings() {}

  /** 校验并返回规范化的小写 UUID 字符串；非法或空值抛出 {@code INVALID_INPUT}。 */
  public static String require(String value) {
    if (value == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      return UUID.fromString(value).toString();
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 校验输入为严格 36 位标准 UUID 字符串并返回小写形式；否则抛出 {@code INVALID_INPUT}。 */
  public static String requireCanonical(String value) {
    String normalized = require(value);
    if (!normalized.equalsIgnoreCase(value)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalized;
  }

  /** 判断字符串是否为严格 36 位标准 UUID。 */
  public static boolean isUuid(String value) {
    if (value == null || value.length() != 36) {
      return false;
    }
    try {
      return UUID.fromString(value).toString().equalsIgnoreCase(value);
    } catch (IllegalArgumentException invalid) {
      return false;
    }
  }
}
