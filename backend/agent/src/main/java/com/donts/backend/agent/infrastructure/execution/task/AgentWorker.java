package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.execution.TaskRunner;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.LockSupport;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;

/**
 * 极简后台任务调度器；仅负责虚拟线程生命周期、并发槽位（最多 2 个）、租约心跳控制通道与领取派发，
 * 所有业务执行、工作流路由与交付核验均委托给应用层 TaskRunner。
 */
@Component
@ConditionalOnWebApplication
@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class AgentWorker implements SmartLifecycle {
  /** 单进程允许的最大并发任务槽位数。 */
  private static final int MAX_CONCURRENCY = 2;

  /** 任务队列领取、过期恢复与心跳续租端口。 */
  private final TaskStore tasks;

  /** 剩余预算检查端口。 */
  private final TaskBudgetStore budgets;

  /** 流式增量持久化端口。 */
  private final TaskStreamStore streams;

  /** 应用层唯一任务执行与交付编排入口。 */
  private final TaskRunner taskRunner;

  /** 可信设备会话身份与撤销状态查询入口。 */
  private final ExecutionIdentity identity;

  /** 本调度器已启动的任务线程集合，用于并发限制和优雅停止。 */
  private final Set<Thread> executions = ConcurrentHashMap.newKeySet();

  /** 正在持久收尾的线程仍占任务槽，但不再接收停止中断。 */
  private final Set<Thread> finishing = ConcurrentHashMap.newKeySet();

  /** 活跃任务线程对应的纯内存取消回调，用于停机时无锁广播取消信号。 */
  private final Map<Thread, Runnable> activeCancellations = new ConcurrentHashMap<>();

  /** 本进程提交后唤醒信号（无 Spring 注入时使用的本地默认信号）。 */
  private final TaskQueueSignal fallbackQueueSignal = new TaskQueueSignal();

  /** 本调度器的生命周期运行标志。 */
  private volatile boolean running;

  /** 本调度器的虚拟线程轮询器。 */
  private Thread poller;

  /** 可选注入的同进程队列唤醒信号。 */
  private final ObjectProvider<TaskQueueSignal> queueSignal;

  /** 可选注入的独立租约控制通道。 */
  private final ObjectProvider<AgentLeaseKeeper> leaseKeeper;

  private TaskQueueSignal resolvedQueueSignal() {
    TaskQueueSignal signal = queueSignal == null ? null : queueSignal.getIfAvailable();
    return signal != null ? signal : fallbackQueueSignal;
  }

  private AgentLeaseKeeper resolvedLeaseKeeper() {
    return leaseKeeper == null ? null : leaseKeeper.getIfAvailable();
  }

  @Override
  public synchronized void start() {
    if (running) {
      return;
    }
    running = true;
    poller = Thread.ofVirtual().name("dontskb-agent-dispatch").start(this::poll);
  }

  private void poll() {
    while (running && !Thread.currentThread().isInterrupted()) {
      try {
        // 1. 先恢复已过期的待批提案与失活运行，再在并发上限内领取新任务。
        tasks.recoverExpired();
        if (executions.size() < MAX_CONCURRENCY) {
          tasks.claim().ifPresent(this::dispatch);
        }
        resolvedQueueSignal().await(Duration.ofSeconds(1));
      } catch (InterruptedException error) {
        Thread.currentThread().interrupt();
      } catch (Exception error) {
        log.warn("Agent 调度受阻，类别：{}", error.getClass().getSimpleName());
        LockSupport.parkNanos(1_000_000_000L);
      }
    }
  }

  private synchronized void dispatch(RunLease lease) {
    // 已领取但停机后返回的租约由持久租约到期恢复，不伪造执行结果。
    if (!running || Thread.currentThread() != poller) {
      return;
    }
    Thread thread = Thread.ofVirtual().name("dontskb-agent-task").unstarted(() -> execute(lease));
    executions.add(thread);
    thread.start();
  }

  private void execute(RunLease lease) {
    AtomicReference<String> stopReason = new AtomicReference<>();
    AtomicBoolean activeFlag = new AtomicBoolean(true);
    Sinks.One<Void> cancelSink = Sinks.one();
    Thread taskThread = Thread.currentThread();
    Runnable cancelExecution =
        () -> {
          activeFlag.set(false);
          cancelSink.tryEmitEmpty();
        };
    activeCancellations.put(taskThread, cancelExecution);
    // 1. 启动独立于模型与工具线程的租约/撤销守护通道，失活时先发出内存取消信号再中断工作线程。
    AgentLeaseKeeper keeper = resolvedLeaseKeeper();
    AutoCloseable controlHandle;
    try {
      controlHandle =
          keeper == null
              ? () -> {}
              : keeper.start(
                  lease,
                  stopped -> {
                    stopReason.compareAndSet(null, stopped);
                    cancelExecution.run();
                    taskThread.interrupt();
                  });
    } catch (RuntimeException error) {
      log.warn("Agent 控制通道启动失败，等待租约恢复");
      activeCancellations.remove(taskThread);
      synchronized (this) {
        executions.remove(taskThread);
      }
      resolvedQueueSignal().afterCommitWake();
      return;
    }
    // 2. 装配本次运行的有序流汇聚器与纯内存运行控制句柄（零 DB 查询与零行锁），完整委托给应用层 TaskRunner。
    BatchedStream stream = new BatchedStream(streams, lease);
    RunControl runControl =
        new RunControl() {
          @Override
          public boolean keepRunning() {
            if (!running) {
              stopReason.compareAndSet(null, TaskBlockerCode.EXECUTION_INTERRUPTED.getCode());
              cancelExecution.run();
              return false;
            }
            return activeFlag.get() && stopReason.get() == null;
          }

          @Override
          public Mono<Void> cancelSignal() {
            return cancelSink.asMono();
          }
        };
    try {
      taskRunner.run(
          lease,
          stream,
          runControl,
          () -> beginFinish(controlHandle),
          stream::close,
          stream::discard,
          stopReason::get);
    } finally {
      // 3. 确保控制通道关闭、并发槽位释放，并唤醒轮询器领取后续任务。
      activeCancellations.remove(taskThread);
      try {
        controlHandle.close();
      } catch (Exception error) {
        log.warn("Agent 控制通道关闭失败");
      }
      synchronized (this) {
        finishing.remove(taskThread);
        executions.remove(taskThread);
      }
      resolvedQueueSignal().afterCommitWake();
    }
  }

  private synchronized void beginFinish(AutoCloseable controlHandle) {
    finishing.add(Thread.currentThread());
    try {
      controlHandle.close();
    } catch (Exception error) {
      log.warn("Agent 控制通道关闭失败");
    }
    // 关闭控制通道后清除中断位，避免虚拟线程上的 PostgreSQL 收尾连接被中断关闭。
    Thread.interrupted();
  }

  @Override
  public synchronized void stop() {
    running = false;
    if (poller != null) {
      poller.interrupt();
    }
    for (Thread thread : executions) {
      if (!finishing.contains(thread)) {
        Runnable cancel = activeCancellations.get(thread);
        if (cancel != null) {
          cancel.run();
        }
        thread.interrupt();
      }
    }
  }

  @Override
  public boolean isRunning() {
    return running;
  }
}
