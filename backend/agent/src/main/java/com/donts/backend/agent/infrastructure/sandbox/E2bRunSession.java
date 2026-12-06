package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.content.artifact.port.ActiveRenderSession;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxExecutionTemplate;
import io.agentscope.harness.agent.sandbox.SandboxContext;
import java.time.Duration;
import java.util.concurrent.CancellationException;
import java.util.concurrent.Executors;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 产品拥有生命周期，Harness仅借用远端执行环境。
 */
@RequiredArgsConstructor
public final class E2bRunSession implements AutoCloseable, ActiveRenderSession {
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
  void startRenewal(RunLease lease) {
    if (run.taskDeadline() == null) {
      return;
    }
    renewal =
        new SandboxLeaseRenewal(
            Executors.newSingleThreadScheduledExecutor(
                Thread.ofVirtual().name("agent-sandbox-renewal").factory()),
            () -> sandbox.checkRenewal(() -> runs.renewIfNeeded(lease, run.id())),
            sandbox::renewalFailed,
            Duration.ofSeconds(30));
    renewal.start();
  }

  public FencedSandbox sandbox() {
    return sandbox;
  }

  public SandboxContext context() {
    return SandboxContext.builder().externalSandbox(sandbox).build();
  }

  /**
   * 判断该会话当前是否健康且仍归属本运行，可供离线渲染等预置程序直接复用。
   *
   * @return 健康且未分离时返回 true
   */
  @Override
  public boolean isHealthy() {
    return !detached && sandbox != null && execution != null && !sandbox.hasFatalFailure();
  }

  /**
   * 在当前活跃沙箱会话的 {@link FencedSandbox} I/O 门控下运行服务端预置程序（如离线渲染器）。
   *
   * @param program 固定程序模板
   * @param input 输入字节载荷
   * @return 受有界上限保护的输出字节数组
   * @throws Exception 授权失效或远端执行失败时抛出
   */
  public byte[] runProgram(SandboxExecutionTemplate program, byte[] input) throws Exception {
    if (detached) {
      throw new IllegalStateException("Sandbox session already detached");
    }
    return sandbox.runUnderIoGate(
        () -> {
          boolean interrupted = false;
          try {
            return execution.execute(program, input);
          } catch (InterruptedException stopped) {
            interrupted = true;
            throw stopped;
          } catch (CancellationException cancelled) {
            interrupted = true;
            throw cancelled;
          } finally {
            if (!interrupted) {
              execution.cleanupFilesQuietly(program);
            }
          }
        });
  }

  /** 若本次运行干净结束且符合热保持条件，释放本地网络句柄而不终止远端实例。 */
  public boolean detachForIdle(RunLease lease, Duration idleTtl) {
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
