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
   *
   * @return 仅当底层会话或终端仍有效且成功续期时返回 true；会话已登出、撤销或失效返回 false
   */
  boolean renewCurrent(long timeoutSeconds);

  /**
   * 当前会话令牌的不可逆摘要（仅用于进程内续期检查节流，不含原始令牌）；无活跃令牌上下文时返回 null。
   */
  default String currentTokenDigest() {
    return null;
  }

  /**
   * 清除当前请求域内缓存的已验身份，用于登出或会话切换后防止复用旧值。
   */
  default void clearCurrentRequestCache() {}

  void logout();
}
