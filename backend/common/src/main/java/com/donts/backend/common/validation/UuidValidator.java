package com.donts.backend.common.validation;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 严格 36 位标准 UUID 校验工具，拒绝 {@link UUID#fromString(String)} 接受的短格式输入。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class UuidValidator {
  /**
   * 标准 8-4-4-4-12 连字符 UUID 字符串固定长度。
   */
  private static final int CANONICAL_UUID_LENGTH = 36;

  /**
   * 判断字符串是否为严格的 36 位标准 UUID（允许大小写十六进制）。
   *
   * @param value 待校验字符串
   * @return 若为合法 36 位标准 UUID 返回 {@code true}
   */
  public static boolean isCanonical(String value) {
    return parseCanonicalOrNull(value) != null;
  }

  /**
   * 校验并返回规范化（小写 36 位）的 UUID 字符串；非法输入抛出 {@link ErrorCode#INVALID_INPUT}。
   *
   * @param value 待校验字符串
   * @return 规范化小写 36 位 UUID 字符串
   */
  public static String requireCanonical(String value) {
    String canonical = parseCanonicalOrNull(value);
    if (canonical == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return canonical;
  }

  /**
   * 校验字符串必须已经是严格小写 36 位标准 UUID；否则抛出 {@link ErrorCode#INVALID_INPUT}。
   *
   * @param value 待校验字符串
   * @return 原样小写 36 位 UUID 字符串
   */
  public static String requireCanonicalLowercase(String value) {
    String canonical = parseCanonicalOrNull(value);
    if (canonical == null || !canonical.equals(value)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return canonical;
  }

  private static String parseCanonicalOrNull(String value) {
    if (value == null || value.length() != CANONICAL_UUID_LENGTH) {
      return null;
    }
    try {
      String canonical = UUID.fromString(value).toString();
      return canonical.equalsIgnoreCase(value) ? canonical : null;
    } catch (IllegalArgumentException _) {
      return null;
    }
  }
}
