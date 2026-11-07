package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集整理状态，稳定编码用于持久化及协议，不依赖枚举名称。
 */
@Getter
@RequiredArgsConstructor
public enum OrganizationState {
  /**
   * 未整理。
   */
  PENDING("pending", "未整理"),
  /**
   * 已整理。
   */
  ORGANIZED("organized", "已整理"),
  /**
   * 已归档。
   */
  ARCHIVED("archived", "已归档");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 业务状态的中文含义。
   */
  private final String desc;

  public static OrganizationState fromCode(String code) {
    for (OrganizationState value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
