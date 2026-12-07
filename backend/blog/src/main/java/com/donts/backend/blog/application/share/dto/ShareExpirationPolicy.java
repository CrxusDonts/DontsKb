package com.donts.backend.blog.application.share.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** 文章分享更新请求的有效期策略，避免 JSON 省略与 null 三态歧义。 */
public enum ShareExpirationPolicy {
  /** 保持原有效期不变（仅允许用于更新已有分享记录）。 */
  KEEP("keep"),
  /** 设为永久有效（清除过期时间）。 */
  NEVER("never"),
  /** 设定明确的未来过期时刻（需同时提供 expiresAt）。 */
  UNTIL("until");

  private final String code;

  ShareExpirationPolicy(String code) {
    this.code = code;
  }

  @JsonValue
  public String getCode() {
    return code;
  }

  @JsonCreator
  public static ShareExpirationPolicy fromCode(String raw) {
    if (raw == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (ShareExpirationPolicy policy : values()) {
      if (policy.code.equals(raw)) {
        return policy;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
