package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskRunContext;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import org.springframework.stereotype.Component;

/** 与阻塞模型和工具隔离的租约、撤销控制通道。 */
@Component
public class AgentLeaseKeeper implements AutoCloseable {
  /** 围栏读取与续租入口。 */
  private final TaskRunContext tasks;

  /** 设备撤销权威入口。 */
  private final ExecutionIdentity identity;

  /** 最多两个活跃任务，控制通道不共享工具线程。 */
  private final ScheduledExecutorService control =
      Executors.newScheduledThreadPool(
          2, Thread.ofVirtual().name("dontskb-agent-control-", 0).factory());

  public AgentLeaseKeeper(TaskRunContext tasks, ExecutionIdentity identity) {
    this.tasks = tasks;
    this.identity = identity;
  }

  /** 每秒核对授权和围栏，每八秒续租；只在失效时回调一次。 */
  public AutoCloseable start(ExecutionLease lease, Consumer<String> stopped) {
    AtomicBoolean active = new AtomicBoolean(true);
    AtomicLong nextRenewal = new AtomicLong(System.nanoTime() + TimeUnit.SECONDS.toNanos(8));
    ScheduledFuture<?> future =
        control.scheduleWithFixedDelay(
            () -> {
              if (!active.get()) {
                return;
              }
              try {
                ExecutionIdentity.SessionReference session =
                    new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest());
                String reason = null;
                if (!identity.isActive(session)) {
                  reason = TaskBlockerCode.SESSION_REVOKED.getCode();
                } else if (System.nanoTime() >= nextRenewal.get()) {
                  if (!tasks.heartbeat(lease)) {
                    reason = TaskBlockerCode.EXECUTION_STOPPED.getCode();
                  }
                  nextRenewal.set(System.nanoTime() + TimeUnit.SECONDS.toNanos(8));
                } else {
                  tasks.remaining(lease);
                }
                synchronized (active) {
                  if (reason != null && active.compareAndSet(true, false)) {
                    stopped.accept(reason);
                  }
                }
              } catch (RuntimeException failure) {
                synchronized (active) {
                  if (active.compareAndSet(true, false)) {
                    stopped.accept(TaskBlockerCode.EXECUTION_INTERRUPTED.getCode());
                  }
                }
              }
            },
            0,
            1,
            TimeUnit.SECONDS);
    return () -> {
      synchronized (active) {
        active.set(false);
      }
      future.cancel(true);
    };
  }

  @Override
  public void close() {
    control.shutdownNow();
  }
}
