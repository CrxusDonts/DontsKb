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

  /** 本次打开是否承接了同一会话上一任务的空闲沙箱实例。 */
  @Getter private final boolean reused;

  /** 会话持有期间的独立期限核验。 */
  private SandboxLeaseRenewal renewal;

  /** 已转入会话热保持时标记，防止后续 close() 误杀已分离的远端实例。 */
  private volatile boolean detached;

  public E2bRunSession(
      FencedSandbox sandbox, SandboxRun run, SandboxRuns runs, E2bExecutionSession execution) {
    this(sandbox, run, runs, execution, false);
  }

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

  /** 若本次运行干净结束且符合热保持条件，释放本地网络句柄而不终止远端实例。 */
  public boolean detachForIdle(
      com.donts.backend.agent.application.task.dto.ExecutionLease lease,
      java.time.Duration idleTtl) {
    try {
      sandbox.throwIfFailed();
    } catch (RuntimeException failed) {
      return false;
    }
    if (renewal != null) {
      renewal.close();
    }
    boolean parked = runs.parkIdle(lease, run.id(), idleTtl);
    if (parked) {
      detached = true;
      execution.close(() -> {});
      return true;
    }
    return false;
  }

  @Override
  public void close() {
    if (detached) {
      return;
    }
    if (renewal != null) {
      renewal.close();
    }
    execution.close(
        () ->
            runs.requestClose(
                run.ownerId(), run.id(), SandboxFailureCode.SESSION_CLOSED.getCode()));
  }
}
