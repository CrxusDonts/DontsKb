package com.donts.backend.identity.interfaces.http.device.dto;

/**
 * 已登录浏览器核对的人类代码，字符串表示不暴露确认代码。
 *
 * @param userCode 人类确认代码
 */
public record DeviceInspectionRequest(String userCode) {
  @Override
  public String toString() {
    return "DeviceInspectionRequest[userCode=REDACTED]";
  }
}
