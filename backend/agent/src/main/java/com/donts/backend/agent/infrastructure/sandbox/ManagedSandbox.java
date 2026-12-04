package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import io.agentscope.harness.agent.sandbox.*;

/**
 * 框架借用的远端环境与致命故障检查，不授予宿主能力。
 */
public interface ManagedSandbox extends Sandbox, SandboxFileTransfer, SandboxFiles {
  ManagedSandbox materialize();

  void recordFatal(Throwable failure);

  void throwIfFailed();
}
