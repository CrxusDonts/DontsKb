package com.donts.backend.identity.interfaces.http.device.dto;

/**
 * 已登录浏览器作出的明确决定，字符串表示不暴露确认代码。
 *
 * @param userCode 人类确认代码
 * @param decision allow或deny
 */
public record DeviceDecisionRequest(String userCode, String decision) {
  @Override
  public String toString() {
    return "DeviceDecisionRequest[userCode=REDACTED, decision=" + decision + "]";
  }
}
