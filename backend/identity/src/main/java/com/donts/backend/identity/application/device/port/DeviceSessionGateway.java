package com.donts.backend.identity.application.device.port;

public interface DeviceSessionGateway {
  /**
   * 由官方会话组件为指定服务端设备UUID发放不透明令牌，秒为有效期单位。
   */
  String issue(String ownerId, String deviceId, long timeoutSeconds);

  /**
   * 仅撤销这个账号的指定设备，不影响浏览器或其他设备。
   */
  void revoke(String ownerId, String deviceId);
}
