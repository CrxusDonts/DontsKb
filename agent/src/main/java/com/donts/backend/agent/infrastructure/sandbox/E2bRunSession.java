package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import io.agentscope.harness.agent.sandbox.SandboxContext;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 产品拥有生命周期，Harness仅借用远端执行环境。
 */
@RequiredArgsConstructor
public final class E2bRunSession implements AutoCloseable {
  /**
   * 不暴露秘密状态的执行适配。
   */
  private final FencedSandbox sandbox;

  /**
   * 原产品运行。
   */
  @Getter private final SandboxRun run;

  /**
   * 生命周期用例。
   */
  private final SandboxRuns runs;

  /**
   * 本次网络请求句柄。
   */
  private final E2bExecutionSession execution;

  /** 会话持有期间的独立期限核验。 */
  private SandboxLeaseRenewal renewal;

  /** 即使模型请求长时间没有工具I/O，仍按原任务围栏检查实例期限。 */
  void startRenewal(com.donts.backend.agent.application.task.dto.ExecutionLease lease) {
    if (run.taskDeadline() == null) {
      return;
    }
    renewal =
        new SandboxLeaseRenewal(
            java.util.concurrent.Executors.newSingleThreadScheduledExecutor(
                Thread.ofVirtual().name("agent-sandbox-renewal").factory()),
            () -> sandbox.checkRenewal(() -> runs.renewIfNeeded(lease, run.id())),
            sandbox::renewalFailed,
            java.time.Duration.ofSeconds(30));
    renewal.start();
  }

  public FencedSandbox sandbox() {
    return sandbox;
  }

  public SandboxContext context() {
    return SandboxContext.builder().externalSandbox(sandbox).build();
  }

  @Override
  public void close() {
    if (renewal != null) {
      renewal.close();
    }
    execution.close(
        () ->
            runs.requestClose(
                run.ownerId(), run.id(), SandboxFailureCode.SESSION_CLOSED.getCode()));
  }
}
