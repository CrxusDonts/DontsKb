package com.donts.backend.identity.application.device.dto;

import lombok.Builder;

/**
 * 一次性设备授权挑战，原始设备代码只在此响应交给请求方。
 *
 * @param deviceCode              32随机字节的Base64URL凭据，不能放入URL或日志
 * @param userCode                人类可核对的确认代码，不直接授权API调用
 * @param verificationUri         浏览器确认页面
 * @param verificationUriComplete 仅附加人类代码的确认页面
 * @param expiresIn               挑战有效秒数
 * @param interval                最小轮询间隔秒数
 */
@Builder
public record DeviceGrant(
    String deviceCode,
    String userCode,
    String verificationUri,
    String verificationUriComplete,
    int expiresIn,
    int interval) {
  @Override
  public String toString() {
    return "DeviceGrant[deviceCode=REDACTED, userCode="
        + userCode
        + ", expiresIn="
        + expiresIn
        + "]";
  }

  /** 构建中的敏感资料同样不得通过日志暴露。 */
  public static class DeviceGrantBuilder {
    @Override
    public String toString() {
      return "DeviceGrantBuilder[deviceCode=<redacted>]";
    }
  }
}
