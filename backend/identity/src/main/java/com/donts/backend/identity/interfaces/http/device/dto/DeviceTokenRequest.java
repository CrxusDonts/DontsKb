package com.donts.backend.identity.interfaces.http.device.dto;

/**
 * 只接受请求体中的一次性设备代码，自动字符串表示隐藏秘密。
 *
 * @param deviceCode 43字符Base64URL代码
 */
public record DeviceTokenRequest(String deviceCode) {
  @Override
  public String toString() {
    return "DeviceTokenRequest[deviceCode=REDACTED]";
  }
}
