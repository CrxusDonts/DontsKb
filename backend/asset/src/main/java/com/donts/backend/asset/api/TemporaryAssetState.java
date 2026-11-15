package com.donts.backend.asset.api;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 临时运行产物与检查点账本状态。
 */
@Getter
@RequiredArgsConstructor
public enum TemporaryAssetState {
  /**
   * 临时字节已写入对象存储且仍在有效保留期内。
   */
  STORED("stored", "已存储"),

  /**
   * 临时字节已超出保留期并完成清理或确认缺失。
   */
  EXPIRED("expired", "已过期");

  /**
   * 稳定持久化与公开契约编码。
   */
  private final String code;

  /**
   * 面向中文维护界面的状态说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析临时资产状态。
   *
   * @param code 临时状态编码
   * @return 对应的临时状态枚举
   */
  public static TemporaryAssetState fromCode(String code) {
    for (TemporaryAssetState value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
