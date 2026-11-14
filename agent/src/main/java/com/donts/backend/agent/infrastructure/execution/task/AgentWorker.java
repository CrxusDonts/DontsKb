package com.donts.backend.agent.infrastructure.execution.task;

import com.donts.backend.agent.application.content.dto.CandidatePendingException;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskRunContext;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchIncompleteException;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.completion.ResearchCheckException;
import com.donts.backend.agent.infrastructure.engine.model.IncompleteModelOutputException;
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

  /**
   * 本调度器的生命周期运行标志。
   */
  private volatile boolean running;

  /**
   * 本调度器的虚拟线程轮询器。
   */
  private Thread poller;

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
        Thread.sleep(500);
      } catch (InterruptedException error) {
        Thread.currentThread().interrupt();
      } catch (Exception error) {
        log.warn("Agent 调度受阻，类别：{}", error.getClass().getSimpleName());
        LockSupport.parkNanos(1_000_000_000L);
      }
    }
  }

  private void dispatch(ExecutionLease lease) {
    Thread thread = Thread.ofVirtual().name("dontskb-agent-task").unstarted(() -> execute(lease));
    executions.add(thread);
    thread.start();
  }

  private void execute(ExecutionLease lease) {
    AtomicReference<String> reason = new AtomicReference<String>();
    try {
      // 1. 模型执行在数据库事务外进行；增量、续租与每次写入各自核对持久租约。
      String answer =
          engine.execute(
              lease,
              text -> tasks.delta(lease, text),
              () -> {
                if (!running) {
                  reason.set(TaskBlockerCode.EXECUTION_INTERRUPTED.getCode());
                  return false;
                }
                if (!identity.isActive(
                    new ExecutionIdentity.SessionReference(
                        lease.ownerId(), lease.sessionDigest()))) {
                  reason.set(TaskBlockerCode.SESSION_REVOKED.getCode());
                  return false;
                }
                boolean active = tasks.heartbeat(lease);
                if (!active) {
                  reason.set(TaskBlockerCode.EXECUTION_STOPPED.getCode());
                }
                return active;
              });
      // 2. 完成前再次核对设备会话，撤销后的输出只能作为受阻执行收尾。
      if (!identity.isActive(
          new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
        tasks.finish(lease, null, TaskBlockerCode.SESSION_REVOKED.getCode());
      } else {
        tasks.finish(lease, answer, null);
      }
    } catch (Exception error) {
      // 3. 将执行失败映射为稳定阻塞原因；收尾写入失败由持久租约恢复处理。
      String code = reason.get();
      if (code == null && error instanceof ApprovalRequiredException) {
        code = TaskBlockerCode.APPROVAL_REQUIRED.getCode();
      }
      if (code == null && error instanceof ResearchCheckException) {
        String resolvedKind =
            tasks.snapshot(lease.ownerId(), lease.conversationId()).tasks().stream()
                .filter(task -> task.id().equals(lease.taskId()))
                .findFirst()
                .orElseThrow()
                .kind();
        code =
            TaskKind.fromCode(resolvedKind) == TaskKind.EDIT
                ? TaskBlockerCode.EDIT_CHECK_FAILED.getCode()
                : TaskBlockerCode.RESEARCH_CHECK_FAILED.getCode();
      }
      if (code == null && error instanceof TavilyResearchIncompleteException research) {
        code = research.code();
      }
      if (code == null && error instanceof CandidatePendingException) {
        code = TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode();
      }
      if (code == null && error instanceof IncompleteModelOutputException) {
        code = TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode();
      }
      if (code == null) {
        code =
            switch (error) {
              case SandboxFailure sandbox -> sandbox.getCode();
              case BusinessException business -> business.getCode().getCode();
              default -> TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode();
            };
      }
      try {
        tasks.finish(lease, null, code);
      } catch (Exception ignored) {
        log.warn("Agent 结果待恢复核实");
      }
    } finally {
      executions.remove(Thread.currentThread());
    }
  }

  @Override
  public synchronized void stop() {
    // 停止继续领取并通知本进程线程退出；未完成任务由持久租约决定恢复结果。
    running = false;
    if (poller != null) {
      poller.interrupt();
    }
    executions.forEach(Thread::interrupt);
  }

  @Override
  public boolean isRunning() {
    return running;
  }
}
