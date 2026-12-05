package com.donts.backend.agent.application.content.artifact.port;

/**
 * 应用层可见的活跃远端渲染会话只读端口；由基础设施沙箱会话实现，供 {@link ArtifactRenderer} 复用已热启动实例而避免冷启。
 */
public interface ActiveRenderSession {
  /**
   * 判断该远端会话当前是否仍健康、未释放且可承接离线渲染程序执行。
   *
   * @return 健康可复用时返回 true
   */
  boolean isHealthy();
}
