package com.donts.backend.agent.infrastructure.execution.task;

import java.util.ArrayDeque;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.publisher.MonoSink;

/** 模型请求在订阅前限制四个活跃与六十四个等待项。 */
@Component
public class AgentModelGate {
  /** 等待槽以 FIFO 顺序分配，取消会移除。 */
  private final ArrayDeque<Waiter> waiting = new ArrayDeque<>();

  /** 当前已分配的许可数。 */
  private int active;

  /** 非阻塞申请；队列已满立即拒绝。 */
  public Mono<Permit> acquire() {
    return Mono.create(
        sink -> {
          Waiter waiter = new Waiter(sink);
          Permit immediate = null;
          synchronized (this) {
            if (active < 4) {
              active++;
              immediate = new Permit();
              waiter.permit = immediate;
            } else if (waiting.size() < 64) {
              waiting.addLast(waiter);
            } else {
              sink.error(new RejectedExecutionException("Model request queue full"));
              return;
            }
          }
          sink.onCancel(() -> cancel(waiter));
          if (immediate != null) {
            sink.success(immediate);
          }
        });
  }

  private void cancel(Waiter waiter) {
    Permit permit;
    synchronized (this) {
      waiting.remove(waiter);
      permit = waiter.permit;
    }
    if (permit != null) {
      permit.close();
    }
  }

  private void release() {
    Waiter next;
    synchronized (this) {
      next = waiting.pollFirst();
      if (next == null) {
        active--;
        return;
      }
      next.permit = new Permit();
    }
    next.sink.success(next.permit);
  }

  private static final class Waiter {
    /** 对应请求的单次结果。 */
    private final MonoSink<Permit> sink;

    /** 已分配但可能尚未交付的许可。 */
    private Permit permit;

    private Waiter(MonoSink<Permit> sink) {
      this.sink = sink;
    }
  }

  /** 仅释放一次，可安全在取消和完成路径共同关闭。 */
  public final class Permit implements AutoCloseable {
    /** 防止重复释放。 */
    private final AtomicBoolean closed = new AtomicBoolean();

    @Override
    public void close() {
      if (closed.compareAndSet(false, true)) {
        release();
      }
    }
  }
}
