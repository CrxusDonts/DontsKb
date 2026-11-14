package com.donts.backend.identity.infrastructure.session;

import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * Sa-Token 设备会话类型命名规则，保证发放、识别和按设备撤销使用同一前缀协议。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class SaTokenDeviceTypes {
  /**
   * 区分于普通浏览器会话的设备会话类型前缀。
   */
  private static final String DEVICE_TYPE_PREFIX = "device:";

  /**
   * 根据服务端设备标识构造 Sa-Token 的 deviceType。
   *
   * @param deviceId 服务端设备标识
   * @return 带前缀的 Sa-Token 设备类型
   */
  public static String toSaDeviceType(String deviceId) {
    return DEVICE_TYPE_PREFIX + deviceId;
  }

  /**
   * 从 Sa-Token 的 deviceType 提取服务端设备标识，非设备会话返回 null。
   *
   * @param deviceType Sa-Token 当前会话设备类型
   * @return 提取出的设备标识，非设备会话时为 null
   */
  public static String extractDeviceId(String deviceType) {
    if (deviceType != null && deviceType.startsWith(DEVICE_TYPE_PREFIX)) {
      return deviceType.substring(DEVICE_TYPE_PREFIX.length());
    }
    return null;
  }
}
