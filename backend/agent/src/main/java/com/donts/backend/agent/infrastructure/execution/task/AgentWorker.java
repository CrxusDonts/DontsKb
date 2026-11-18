package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.content.dto.CandidatePendingException;
import com.donts.backend.agent.application.content.dto.PreparedWorkflowReview;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskRunContext;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchIncompleteException;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.workflow.DocumentWorkflowExecutor;
import com.donts.backend.agent.infrastructure.engine.workflow.WorkflowBlocked;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.LockSupport;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnWebApplication
@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class AgentWorker implements SmartLifecycle {
  /**
   * 读取任务并校验执行租约。
   */
  private final TaskRunContext tasks;

  /**
   * 执行模型与工具调用的 Agent 引擎。
   */
  private final AgentEngine engine;

  /**
   * 可信设备会话身份与撤销状态查询入口。
   */
  private final ExecutionIdentity identity;

  /**
   * 本调度器已启动的任务线程集合，用于并发限制和停止。
   */
  private final Set<Thread> executions = ConcurrentHashMap.newKeySet();

  /** 正在持久收尾的线程仍占任务槽，但不再接收停止中断。 */
  private final Set<Thread> finishing = ConcurrentHashMap.newKeySet();

  /**
   * 本调度器的生命周期运行标志。
   */
  private volatile boolean running;

  /**
   * 本调度器的虚拟线程轮询器。
   */
  private Thread poller;

  /** 本进程提交后唤醒，持久队列仍提供跨进程兜底。 */
  private TaskQueueSignal queueSignal = new TaskQueueSignal();

  /** 独立于工具和模型执行器的租约控制通道。 */
  private AgentLeaseKeeper leaseKeeper;

  /** 处理已有明确文章目标的任务。 */
  private DocumentWorkflowExecutor documentWorkflows;

  @org.springframework.beans.factory.annotation.Autowired
  public void setDocumentWorkflows(DocumentWorkflowExecutor workflows) {
    this.documentWorkflows = workflows;
  }

  @org.springframework.beans.factory.annotation.Autowired
  public void setLeaseKeeper(AgentLeaseKeeper keeper) {
    this.leaseKeeper = keeper;
  }

  @org.springframework.beans.factory.annotation.Autowired
  public void setQueueSignal(TaskQueueSignal signal) {
    this.queueSignal = signal;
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
        // 先恢复已过期的持久执行，再在本进程并发上限内领取任务。
        tasks.recoverExpired();
        if (executions.size() < 2) {
          tasks.claim().ifPresent(this::dispatch);
        }
        queueSignal.await(java.time.Duration.ofSeconds(1));
      } catch (InterruptedException error) {
        Thread.currentThread().interrupt();
      } catch (Exception error) {
        log.warn("Agent 调度受阻，类别：{}", error.getClass().getSimpleName());
        LockSupport.parkNanos(1_000_000_000L);
      }
    }
  }

  private synchronized void dispatch(ExecutionLease lease) {
    // 已领取但停机后返回的租约由持久租约到期恢复，不伪造执行结果。
    if (!running || Thread.currentThread() != poller) {
      return;
    }
    Thread thread = Thread.ofVirtual().name("dontskb-agent-task").unstarted(() -> execute(lease));
    executions.add(thread);
    thread.start();
  }

  private void execute(ExecutionLease lease) {
    AtomicReference<String> reason = new AtomicReference<String>();
    Thread taskThread = Thread.currentThread();
    AutoCloseable control;
    try {
      control =
          leaseKeeper == null
              ? () -> {}
              : leaseKeeper.start(
                  lease,
                  stopped -> {
                    reason.compareAndSet(null, stopped);
                    taskThread.interrupt();
                  });
    } catch (RuntimeException error) {
      // 控制通道未建立，不启动引擎；已领取租约由到期恢复。
      log.warn("Agent 控制通道启动失败，等待租约恢复");
      synchronized (this) {
        executions.remove(taskThread);
      }
      queueSignal.afterCommitWake();
      return;
    }
    BatchedStream stream = new BatchedStream(tasks, lease);
    try {
      DocumentWorkflowSource workflow =
          documentWorkflows == null ? null : documentWorkflows.source(lease);
      if (workflow != null) {
        PreparedWorkflowReview review =
            documentWorkflows.prepare(lease, workflow, () -> active(lease, reason));
        beginFinish(control);
        if (!identity.isActive(
            new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
          tasks.finish(lease, null, TaskBlockerCode.SESSION_REVOKED.getCode());
        } else {
          documentWorkflows.publishReview(lease, workflow, review);
        }
        return;
      }
      // 1. 模型执行在数据库事务外进行；增量、续租与每次写入各自核对持久租约。
      com.donts.backend.agent.application.task.dto.AgentExecutionOutcome outcome =
          engine.execute(lease, stream, () -> active(lease, reason));
      beginFinish(control);
      // 2. 完成前再次核对设备会话，撤销后的输出只能作为受阻执行收尾。
      if (!identity.isActive(
          new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
        stream.discard();
        tasks.finish(lease, null, TaskBlockerCode.SESSION_REVOKED.getCode());
      } else {
        stream.close();
        tasks.finish(lease, outcome);
      }
    } catch (Exception error) {
      beginFinish(control);
      try {
        stream.discard();
      } catch (Exception ignored) {
        log.warn("Agent 流缓冲提交失败");
      }
      // 3. 将执行失败映射为稳定阻塞原因；收尾写入失败由持久租约恢复处理。
      Exception classified =
          error instanceof java.util.concurrent.CompletionException completion
                  && completion.getCause() instanceof Exception cause
              ? cause
              : error;
      String code = failureCode(lease, reason, classified);
      try {
        tasks.finish(lease, null, code);
      } catch (Exception ignored) {
        log.warn("Agent 结果待恢复核实");
      }
    } finally {
      try {
        control.close();
      } catch (Exception error) {
        log.warn("Agent 控制通道关闭失败");
      }
      synchronized (this) {
        finishing.remove(Thread.currentThread());
        executions.remove(Thread.currentThread());
      }
      queueSignal.afterCommitWake();
    }
  }

  private synchronized void beginFinish(AutoCloseable control) {
    finishing.add(Thread.currentThread());
    try {
      control.close();
    } catch (Exception error) {
      log.warn("Agent 控制通道关闭失败");
    }
    // 关闭控制后清除中断，避免虚拟线程的 PostgreSQL 连接被中断关闭。
    Thread.interrupted();
  }

  private String failureCode(
      ExecutionLease lease, AtomicReference<String> reason, Exception error) {
    String code = reason.get();
    if (TaskBlockerCode.EXECUTION_INTERRUPTED.getCode().equals(code)
        && running
        && !interruptedFailure(error)) {
      code = null;
    }
    if (code == null) {
      code = revokedCode(lease);
    }
    if (code == null && error instanceof ApprovalRequiredException) {
      code = TaskBlockerCode.APPROVAL_REQUIRED.getCode();
    }
    if (code == null && error instanceof TavilyResearchIncompleteException research) {
      code = research.code();
    }
    if (code == null && error instanceof CandidatePendingException) {
      code = TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode();
    }
    if (code == null) {
      code =
          switch (error) {
            case SandboxFailure sandbox -> sandbox.getCode();
            case WorkflowBlocked workflow -> workflow.getCode();
            case BusinessException business -> business.getCode().getCode();
            default -> TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode();
          };
    }
    return code;
  }

  private boolean interruptedFailure(Throwable error) {
    Throwable current = error;
    while (current != null) {
      if (current instanceof InterruptedException
          || current instanceof java.util.concurrent.CancellationException) {
        return true;
      }
      current = current.getCause();
    }
    return false;
  }

  private boolean active(ExecutionLease lease, AtomicReference<String> reason) {
    if (!running) {
      reason.set(TaskBlockerCode.EXECUTION_INTERRUPTED.getCode());
      return false;
    }
    if (!identity.isActive(
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      reason.set(TaskBlockerCode.SESSION_REVOKED.getCode());
      return false;
    }
    boolean active;
    if (leaseKeeper == null) {
      active = tasks.heartbeat(lease);
    } else {
      try {
        tasks.remaining(lease);
        active = reason.get() == null;
      } catch (BusinessException stopped) {
        active = false;
      }
    }
    if (!active) {
      reason.compareAndSet(null, TaskBlockerCode.EXECUTION_STOPPED.getCode());
    }
    return active;
  }

  private String revokedCode(ExecutionLease lease) {
    try {
      if (!identity.isActive(
          new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
        return TaskBlockerCode.SESSION_REVOKED.getCode();
      }
    } catch (RuntimeException unavailable) {
      log.warn("设备会话状态暂不可用");
    }
    return null;
  }

  @Override
  public synchronized void stop() {
    // 停止继续领取并通知本进程线程退出；未完成任务由持久租约决定恢复结果。
    running = false;
    if (poller != null) {
      poller.interrupt();
    }
    executions.stream().filter(thread -> !finishing.contains(thread)).forEach(Thread::interrupt);
  }

  @Override
  public boolean isRunning() {
    return running;
  }
}
