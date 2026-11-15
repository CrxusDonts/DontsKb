package com.donts.backend.agent.infrastructure.execution.sandbox;

import com.donts.backend.agent.application.sandbox.*;
import java.util.concurrent.locks.LockSupport;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.*;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * 专用持久清理领取与七天临时文件到期；停写备份时随后端一起停止。
 */
@Component
@ConditionalOnWebApplication
@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class SandboxRecoveryWorker implements SmartLifecycle {
  /**
   * 原operation/remoteId的核实与回收。
   */
  private final SandboxRuns runs;

  /**
   * 仅临时检查点到期，不碰已发布作品。
   */
  private final WorkspaceCheckpoints checkpoints;

  /**
   * 本进程轮询状态。
   */
  private volatile boolean running;

  /**
   * 不占Servlet线程的有界清理器。
   */
  private Thread poller;

  @Override
  public synchronized void start() {
    if (running) {
      return;
    }
    running = true;
    poller =
        Thread.ofVirtual()
            .name("dontskb-sandbox-recovery")
            .start(
                () -> {
                  while (running && !Thread.currentThread().isInterrupted()) {
                    try {
                      runs.recoverExpired();
                      checkpoints.expireDue();
                      Thread.sleep(2000);
                    } catch (InterruptedException stopped) {
                      Thread.currentThread().interrupt();
                    } catch (RuntimeException unavailable) {
                      log.warn("沙箱回收待重试，类别：{}", unavailable.getClass().getSimpleName());
                      LockSupport.parkNanos(2_000_000_000L);
                    }
                  }
                });
  }

  @Override
  public synchronized void stop() {
    running = false;
    if (poller != null) {
      poller.interrupt();
    }
  }

  @Override
  public boolean isRunning() {
    return running;
  }
}
