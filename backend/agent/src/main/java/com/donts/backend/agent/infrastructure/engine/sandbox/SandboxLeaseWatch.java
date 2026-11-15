package com.donts.backend.agent.infrastructure.engine.sandbox;

import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

/**
 * 创建、材料导入和归档期间也续租；失效后停止续租，由原运行账本负责回收。
 */
public final class SandboxLeaseWatch implements AutoCloseable {
  /**
   * 退出标志。
   */
  private final AtomicBoolean closed = new AtomicBoolean();

  /**
   * 有界于本次execute的虚拟线程，不运行模型或工具。
   */
  private final Thread watcher;

  public SandboxLeaseWatch(BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    watcher =
        Thread.ofVirtual()
            .name("dontskb-sandbox-lease")
            .start(
                () -> {
                  try {
                    while (!closed.get()) {
                      Thread.sleep(1000);
                      if (!closed.get() && !active.getAsBoolean()) {
                        return;
                      }
                    }
                  } catch (InterruptedException stopped) {
                    Thread.currentThread().interrupt();
                  } catch (RuntimeException unavailable) {
                    /* 不擅自延长失败租约，后续命令围栏与持久恢复仍独立校验。 */
                  }
                });
  }

  @Override
  public void close() {
    closed.set(true);
    watcher.interrupt();
  }
}
