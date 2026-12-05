package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.content.artifact.port.ActiveRenderSession;

/** 运行租约绑定的沙箱文件读取与活跃渲染会话访问能力。 */
public interface SandboxFiles {
  /** 沙箱模板中的工作区根路径。 */
  String WORKSPACE_ROOT = "/home/user/workspace";

  byte[] downloadFile(String path) throws Exception;

  void recordFatal(Throwable failure);

  /**
   * 返回当前已打开且健康的远端会话（供离线图表渲染复用），未打开或不健康时返回 null 且绝不触发冷启。
   *
   * @return 活跃健康渲染会话，或 null
   */
  default ActiveRenderSession activeRenderSession() {
    return null;
  }
}
