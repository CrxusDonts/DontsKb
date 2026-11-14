package com.donts.backend.agent.infrastructure.execution.externalaction;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.dto.ExternalActionMode;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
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
public class ExternalActionWorker implements SmartLifecycle {
  /**
   * 持久化外部操作调度与结果回写入口。
   */
  private final ExternalActionStore operations;

  /**
   * 已冻结审批提案的读取入口。
   */
  private final ApprovalStore proposals;

  /**
   * 执行 MCP 协议调用与受控工具定义校验的入口。
   */
  private final McpGateway gateway;

  /**
   * 本调度器已启动的外部操作线程集合。
   */
  private final Set<Thread> active = ConcurrentHashMap.newKeySet();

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
    poller = Thread.ofVirtual().name("agent-external-dispatch").start(this::poll);
  }

  private void poll() {
    while (running && !Thread.currentThread().isInterrupted()) {
      try {
        // 仅在本进程并发上限内领取；操作队列与隔离令牌决定跨进程执行归属。
        if (active.size() < 2) {
          operations.claim().ifPresent(this::dispatch);
        }
        Thread.sleep(500);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
      } catch (Exception e) {
        log.warn("外部操作调度受阻：{}", e.getClass().getSimpleName());
        LockSupport.parkNanos(1_000_000_000L);
      }
    }
  }

  private void dispatch(ExternalActionLease lease) {
    Thread thread =
        Thread.ofVirtual().name("agent-external-operation").unstarted(() -> execute(lease));
    active.add(thread);
    thread.start();
  }

  private void execute(ExternalActionLease lease) {
    AtomicBoolean dispatched = new AtomicBoolean();
    try {
      // 1. 派发前再次核对持久授权，原提案正文提供稳定操作键与完整输入。
      boolean write = lease.actionMode() == ExternalActionMode.WRITE;
      McpConnectionData c = operations.authorize(lease, write);
      McpActionContent action =
          JsonUtils.fromJson(
              proposals.body(lease.ownerId(), lease.proposalId()), McpActionContent.class);
      // 2. 远程调用不占数据库事务；在真正派发处记录标记以区分明确拒绝与未知结果。
      ExternalReceipt receipt =
          gateway.perform(
              c,
              action,
              lease.proposalId(),
              !write,
              () -> {
                if (!running) {
                  throw new CancellationException();
                }
                operations.authorize(lease, write);
              },
              () -> dispatched.set(true));
      operations.finish(lease, receipt);
    } catch (Exception e) {
      try {
        // 3. 已派发写入或失败核实继续保留未知状态；明确未派发才可拒绝。
        if (dispatched.get() || lease.actionMode() == ExternalActionMode.LOOKUP) {
          operations.unknown(lease);
        } else {
          operations.rejectBeforeDispatch(
              lease,
              e instanceof BusinessException failure
                  ? failure.getCode().getCode() + "_before_dispatch"
                  : "execution_failed_before_dispatch");
        }
      } catch (Exception ignored) {
        log.warn("外部结果待持久核实");
      }
    } finally {
      active.remove(Thread.currentThread());
    }
  }

  @Override
  public synchronized void stop() {
    // 先停止领取再中断本进程在途线程，取消不能证明远程写入尚未发生。
    running = false;
    if (poller != null) {
      poller.interrupt();
    }
    for (Thread t : active) {
      t.interrupt();
    }
  }

  @Override
  public boolean isRunning() {
    return running;
  }

  @Override
  public int getPhase() {
    return 0;
  }
}
