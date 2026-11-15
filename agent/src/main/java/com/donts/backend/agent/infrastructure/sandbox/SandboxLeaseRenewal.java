package com.donts.backend.agent.infrastructure.sandbox;

import java.time.Duration;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;

/** 在实例仍被任务持有时独立检查其到期，避免长模型请求饿死沙箱租期。 */
@RequiredArgsConstructor
public final class SandboxLeaseRenewal implements AutoCloseable {
  /** 本实例专用控制通道。 */
  private final ScheduledExecutorService scheduler;

  /** 围栏内预算检查、事务外核验和围栏内提交。 */
  private final Runnable check;

  /** 无法安全续期时锁存执行错误。 */
  private final Consumer<RuntimeException> failure;

  /** 检查间隔。 */
  private final Duration interval;

  /** 关闭后不允许继续更新。 */
  private final AtomicBoolean closed = new AtomicBoolean();

  /** 唯一周期任务。 */
  private ScheduledFuture<?> task;

  /** 开始本实例唯一的周期检查。 */
  public synchronized void start() {
    if (task != null || closed.get() || interval.isNegative() || interval.isZero()) {
      throw new IllegalStateException("Invalid sandbox renewal lifecycle");
    }
    task =
        scheduler.scheduleWithFixedDelay(
            this::check, interval.toMillis(), interval.toMillis(), TimeUnit.MILLISECONDS);
  }

  private void check() {
    if (closed.get()) {
      return;
    }
    try {
      check.run();
    } catch (RuntimeException error) {
      if (!closed.get()) {
        failure.accept(error);
      }
    }
  }

  @Override
  public synchronized void close() {
    closed.set(true);
    if (task != null) {
      task.cancel(true);
    }
    scheduler.shutdownNow();
  }
}
