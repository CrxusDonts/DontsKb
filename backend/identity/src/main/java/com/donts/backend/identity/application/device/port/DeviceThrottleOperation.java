package com.donts.backend.identity.application.device.port;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 设备授权链路按操作维度实施限流的稳定操作分类。
 */
@Getter
@RequiredArgsConstructor
public enum DeviceThrottleOperation {
  /**
   * 发起设备授权挑战。
   */
  DEVICE_AUTHORIZE("device-authorize", "发起设备授权"),

  /**
   * 核对人类确认码与挑战详情。
   */
  DEVICE_INSPECT("device-inspect", "核对设备确认码"),

  /**
   * 提交批准或拒绝授权决定。
   */
  DEVICE_DECISION("device-decision", "提交设备授权决定"),

  /**
   * 设备端轮询兑换访问令牌。
   */
  DEVICE_TOKEN("device-token", "轮询设备令牌");

  /**
   * 构成共享限流键命名空间的稳定操作编码。
   */
  private final String code;

  /**
   * 限流操作的中文业务含义。
   */
  private final String desc;
}
