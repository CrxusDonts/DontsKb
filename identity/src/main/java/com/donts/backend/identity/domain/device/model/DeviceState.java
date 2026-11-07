package com.donts.backend.identity.domain.device.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum DeviceState {
  /**
   * 等待浏览器中的可信账号决定。
   */
  PENDING("pending", "等待授权"),
  /**
   * 已批准，尚未被设备兑换。
   */
  APPROVED("approved", "已批准"),
  /**
   * 用户明确拒绝。
   */
  DENIED("denied", "已拒绝"),
  /**
   * 设备已兑换一次，不能再次发放会话。
   */
  CONSUMED("consumed", "已兑换");

  /**
   * 持久化与公开状态编码。
   */
  private final String code;

  /**
   * 状态中文含义。
   */
  private final String desc;

  public static DeviceState fromCode(String code) {
    for (DeviceState state : values()) {
      if (state.code.equals(code)) {
        return state;
      }
    }
    throw new IllegalArgumentException("Unknown device state");
  }
}
