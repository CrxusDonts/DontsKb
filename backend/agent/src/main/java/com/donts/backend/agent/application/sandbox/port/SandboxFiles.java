package com.donts.backend.agent.application.sandbox.port;

/** 运行租约绑定的沙箱文件读取能力。 */
public interface SandboxFiles {
  /** 沙箱模板中的工作区根路径。 */
  String WORKSPACE_ROOT = "/home/user/workspace";

  byte[] downloadFile(String path) throws Exception;

  void recordFatal(Throwable failure);
}
