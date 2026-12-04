package com.donts.backend.common.search;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 搜索查询词统一归一化与安全校验工具：去除首尾空白、限制码点上限、拒绝控制符、孤立代理对及非法 UTF-8 字符。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class SearchQueryText {
  /**
   * 默认允许的最大搜索词码点数。
   */
  public static final int DEFAULT_MAX_CODE_POINTS = 200;

  /**
   * 使用默认上限（200 码点）校验并归一化搜索查询词。
   *
   * @param query 原始查询词
   * @return 去除首尾空白后的合法查询词
   */
  public static String normalize(String query) {
    return normalize(query, DEFAULT_MAX_CODE_POINTS);
  }

  /**
   * 使用指定码点上限校验并归一化输入文本。
   *
   * @param query 原始文本
   * @param maxCodePoints 允许的最大 Unicode 码点数，必须大于 0
   * @return 去除首尾空白后的合法文本
   */
  public static String normalize(String query, int maxCodePoints) {
    if (query == null || maxCodePoints < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = query.strip();
    if (normalized.isEmpty()
        || normalized.codePointCount(0, normalized.length()) > maxCodePoints
        || normalized
            .codePoints()
            .anyMatch(
                codePoint ->
                    Character.isISOControl(codePoint)
                        || (codePoint >= Character.MIN_SURROGATE
                            && codePoint <= Character.MAX_SURROGATE))
        || !StandardCharsets.UTF_8.newEncoder().canEncode(normalized)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalized;
  }
}
