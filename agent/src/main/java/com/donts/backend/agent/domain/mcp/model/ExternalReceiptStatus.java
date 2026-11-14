package com.donts.backend.agent.domain.mcp.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 外部系统回执中的处理状态。
 */
@Getter
@RequiredArgsConstructor
public enum ExternalReceiptStatus {
  /**
   * 远端确认已生效。
   */
  APPLIED("applied", "远端确认已生效"),
  /**
   * 远端明确拒绝。
   */
  REJECTED("rejected", "远端明确拒绝"),
  /**
   * 远端仍在处理。
   */
  PENDING("pending", "远端仍在处理"),
  /**
   * 远端未查到原操作。
   */
  NOT_FOUND("not_found", "远端未查到原操作");

  /**
   * 外部系统回执协议约定的稳定编码。
   */
  private final String code;

  /**
   * 回执状态的中文说明。
   */
  private final String desc;

  /**
   * 将回执状态编码解析为枚举。
   *
   * @param code 回执状态编码
   * @return 对应的外部回执状态
   */
  public static ExternalReceiptStatus fromCode(String code) {
    for (ExternalReceiptStatus status : values()) {
      if (status.code.equals(code)) {
        return status;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
