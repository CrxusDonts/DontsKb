package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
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

/** 与阻塞模型和工具隔离的租约、预算及会话撤销控制通道。 */
@Component
public class AgentLeaseKeeper implements AutoCloseable {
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
   * 构造独立的后台租约守护通道。
   *
   * @param tasks 任务与租约心跳端口
   * @param budgets 预算检查端口
   * @param identity 会话实时有效性校验接口
   */
  public AgentLeaseKeeper(TaskStore tasks, TaskBudgetStore budgets, ExecutionIdentity identity) {
    this.tasks = tasks;
    this.budgets = budgets;
    this.identity = identity;
  }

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
                  budgets.remaining(lease);
                }
                // 2. 仅首次失活时通知工作线程中断，避免重复回调。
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
