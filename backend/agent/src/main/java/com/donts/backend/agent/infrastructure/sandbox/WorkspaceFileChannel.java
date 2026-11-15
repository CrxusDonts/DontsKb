package com.donts.backend.agent.infrastructure.sandbox;

import io.agentscope.harness.agent.sandbox.SandboxFileTransfer;

/**
 * 产品投影入口与普通模型文件写入口分离，root权限仅运行固定准备程序。
 */
interface WorkspaceFileChannel extends SandboxFileTransfer {
  byte[] snapshot() throws Exception;

  /** 远端两轮有界文件扫描；不支持时由调用方重新归档。 */
  default String fingerprint() throws Exception {
    throw new UnsupportedOperationException("Workspace fingerprint unavailable");
  }

  void projectReadOnly(String relativePath, byte[] bytes) throws Exception;
}
