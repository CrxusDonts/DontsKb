package com.donts.backend.agent.infrastructure.sandbox;

import io.agentscope.harness.agent.sandbox.SandboxFileTransfer;

/**
 * 产品投影入口与普通模型文件写入口分离，root权限仅运行固定准备程序。
 */
interface WorkspaceFileChannel extends SandboxFileTransfer {
  byte[] snapshot() throws Exception;

  void projectReadOnly(String relativePath, byte[] bytes) throws Exception;
}
