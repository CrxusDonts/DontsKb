package com.donts.backend.identity.domain.device.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 用户在浏览器中对设备授权请求作出的明确决定动作。
 */
@Getter
@RequiredArgsConstructor
public enum DeviceDecisionAction {
  /**
   * 批准当前设备授权请求。
   */
  ALLOW("allow", "允许授权"),

  /**
   * 拒绝当前设备授权请求。
   */
  DENY("deny", "拒绝授权");

  /**
   * 对外接口约定的动作编码。
   */
  private final String code;

  /**
   * 授权动作的中文业务含义。
   */
  private final String desc;

  /**
   * 将协议传入的决定编码解析为领域动作枚举。
   *
   * @param code 协议决定编码
   * @return 对应的决定动作枚举
   */
  public static DeviceDecisionAction fromCode(String code) {
    if (code == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (DeviceDecisionAction action : values()) {
      if (action.code.equals(code)) {
        return action;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
