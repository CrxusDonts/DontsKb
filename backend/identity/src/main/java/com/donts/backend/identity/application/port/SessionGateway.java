package com.donts.backend.identity.application.port;

public interface SessionGateway {
  String login(String userId);

  String currentUserId();

  long remainingSeconds();

  /**
   * 当前可信会话绑定的设备UUID；普通浏览器会话返回null。
   */
  String currentDeviceId();

  /**
   * 延长当前不透明会话在存储中的剩余有效期（单位秒），不签发新令牌。
   */
  void renewCurrent(long timeoutSeconds);

  void logout();
}
