package com.donts.backend.identity.domain.device.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 核对设备授权码时返回的状态，包含根据有效期计算的过期状态。
 */
@Getter
@RequiredArgsConstructor
public enum DeviceInspectionStatus {
  /**
   * 等待浏览器账号批准或拒绝。
   */
  PENDING("pending", "等待授权"),

  /**
   * 已被账号批准，等待设备轮询兑换。
   */
  APPROVED("approved", "已批准"),

  /**
   * 已被账号拒绝。
   */
  DENIED("denied", "已拒绝"),

  /**
   * 已被设备完成一次性令牌兑换。
   */
  CONSUMED("consumed", "已兑换"),

  /**
   * 已超过授权挑战有效期，不可再批准或兑换。
   */
  EXPIRED("expired", "已过期");

  /**
   * 对外接口返回的稳定状态编码。
   */
  private final String code;

  /**
   * 状态的中文业务含义。
   */
  private final String desc;

  /**
   * 结合持久化状态与当前是否过期计算对外核对状态。
   *
   * @param state 持久化的设备授权状态
   * @param expired 当前时刻是否已经过期
   * @return 对应的对外核对状态
   */
  public static DeviceInspectionStatus from(DeviceState state, boolean expired) {
    if (expired) {
      return EXPIRED;
    }
    return switch (state) {
      case PENDING -> PENDING;
      case APPROVED -> APPROVED;
      case DENIED -> DENIED;
      case CONSUMED -> CONSUMED;
    };
  }
}
