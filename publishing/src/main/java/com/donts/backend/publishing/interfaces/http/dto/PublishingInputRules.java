package com.donts.backend.publishing.interfaces.http.dto;

import com.donts.backend.core.BusinessException;
import com.donts.backend.core.ErrorCode;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 发布HTTP输入共用的修订规则，缺失值由协议边界明确拒绝。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class PublishingInputRules {
  static void revision(Long value, boolean initial) {
    if (value == null || value < (initial ? 0 : 1)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
