package com.donts.backend.identity.application.device;

public interface IdentityRequestThrottle {
  /**
   * 按操作及可信来源或账号执行跨实例每分钟限流，不传入原始凭据作为键。
   */
  void checkPerMinute(String operation, String subject, int limit);
}
