package com.donts.backend.identity.application.device.port;

public interface IdentityRequestThrottle {
  /**
   * 按操作及可信来源或账号执行跨实例每分钟限流，不传入原始凭据作为键。
   *
   * @param operation 受限流的设备操作类型
   * @param subject 可信限流主体（来源地址或账号标识）
   * @param limit 每分钟允许的请求上限
   */
  void checkPerMinute(DeviceThrottleOperation operation, String subject, int limit);
}
