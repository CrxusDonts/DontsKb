package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/** 与阻塞模型和工具隔离的租约、预算及会话撤销控制通道。 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentLeaseKeeper implements AutoCloseable {
  /** 在 30 秒租约宽限期内允许容忍的连续瞬时依赖异常次数上限。 */
  public static final int MAX_CONSECUTIVE_TRANSIENT_FAILURES = 2;

  /** 租约心跳与任务状态持久化端口。 */
  private final TaskStore tasks;

  /** 围栏内活跃时间与剩余预算查询端口。 */
  private final TaskBudgetStore budgets;

  /** 设备会话撤销权威入口。 */
  private final ExecutionIdentity identity;

  /** 最多两个活跃任务，控制通道不共享模型或工具阻塞线程。 */
  private final ScheduledExecutorService control =
      Executors.newScheduledThreadPool(
          2, Thread.ofVirtual().name("dontskb-agent-control-", 0).factory());

  /**
   * 每秒核对设备会话与预算围栏，每八秒续期租约；仅在首次检测到失活时触发一次停止回调。
   *
   * @param lease 当前运行持有的可信租约
   * @param stopped 租约失活或会话撤销回调，接收稳定阻塞编码
   * @return 用于关闭本次定时守护的句柄
   */
  public AutoCloseable start(RunLease lease, Consumer<String> stopped) {
    AtomicBoolean active = new AtomicBoolean(true);
    AtomicLong nextRenewal = new AtomicLong(System.nanoTime() + TimeUnit.SECONDS.toNanos(8));
    AtomicInteger consecutiveTransientFailures = new AtomicInteger(0);
    ScheduledFuture<?> future =
        control.scheduleWithFixedDelay(
            () -> {
              if (!active.get()) {
                return;
              }
              try {
                // 1. 先检查发起会话是否已撤销，再按周期执行心跳续期或预算围栏检查。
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
                  budgets.remainingReadOnly(lease);
                }
                consecutiveTransientFailures.set(0);
                // 2. 仅首次失活时通知工作线程中断，避免重复回调。
                if (reason != null) {
                  notifyStopped(active, stopped, reason);
                }
              } catch (RuntimeException failure) {
                handleTickFailure(lease, active, stopped, consecutiveTransientFailures, failure);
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

  private void handleTickFailure(
      RunLease lease,
      AtomicBoolean active,
      Consumer<String> stopped,
      AtomicInteger consecutiveTransientFailures,
      RuntimeException failure) {
    String fatalReason = fatalControlReason(failure);
    if (fatalReason != null) {
      log.warn(
          "Agent 控制通道检测到明确终止状态：taskId={}, runId={}, reason={}",
          lease.taskId(),
          lease.runId(),
          fatalReason);
      notifyStopped(active, stopped, fatalReason);
      return;
    }
    int failures = consecutiveTransientFailures.incrementAndGet();
    if (failures <= MAX_CONSECUTIVE_TRANSIENT_FAILURES) {
      log.warn(
          "Agent 控制通道遇到瞬时异常，租约宽限期内继续重试：taskId={}, runId={}, failures={}, cause={}",
          lease.taskId(),
          lease.runId(),
          failures,
          failure.getClass().getSimpleName());
      return;
    }
    log.warn(
        "Agent 控制通道连续瞬时异常超过阈值，终止本次运行：taskId={}, runId={}, failures={}, cause={}",
        lease.taskId(),
        lease.runId(),
        failures,
        failure.getClass().getSimpleName());
    notifyStopped(active, stopped, TaskBlockerCode.EXECUTION_INTERRUPTED.getCode());
  }

  private static String fatalControlReason(RuntimeException failure) {
    if (!(failure instanceof BusinessException business)) {
      return null;
    }
    ErrorCode code = business.getCode();
    if (code == ErrorCode.UNAUTHENTICATED) {
      return TaskBlockerCode.SESSION_REVOKED.getCode();
    }
    if (code == ErrorCode.AGENT_LEASE_LOST) {
      return TaskBlockerCode.EXECUTION_STOPPED.getCode();
    }
    if (code == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
      return ErrorCode.AGENT_BUDGET_EXHAUSTED.getCode();
    }
    return null;
  }

  private static void notifyStopped(AtomicBoolean active, Consumer<String> stopped, String reason) {
    synchronized (active) {
      if (active.compareAndSet(true, false)) {
        stopped.accept(reason);
      }
    }
  }

  @Override
  public void close() {
    control.shutdownNow();
  }
}
