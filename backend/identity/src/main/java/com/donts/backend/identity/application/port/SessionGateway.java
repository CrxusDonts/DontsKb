package com.donts.backend.identity.application.port;

public interface SessionGateway {
  String login(String userId);

  String currentUserId();

  long remainingSeconds();

  /**
   * 当前可信会话绑定的设备UUID；普通浏览器会话返回null。
   */
  String currentDeviceId();

  void logout();
}
