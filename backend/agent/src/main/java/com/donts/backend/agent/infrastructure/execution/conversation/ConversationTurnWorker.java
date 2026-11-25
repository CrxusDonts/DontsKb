package com.donts.backend.agent.infrastructure.execution.conversation;

import com.donts.backend.agent.application.conversation.AsyncConversationTurns;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnJob;
import com.donts.backend.agent.application.conversation.port.ConversationTurnQueue;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.locks.LockSupport;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/** 有界轮询持久首轮队列，租约过期后允许其他进程恢复。 */
@Component
@ConditionalOnWebApplication
@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class ConversationTurnWorker implements SmartLifecycle {
  /** 首轮队列。 */
  private final ConversationTurnQueue queue;

  /** 首轮业务处理。 */
  private final AsyncConversationTurns turns;

  /** 受控虚拟线程。 */
  private final List<Thread> workers = new ArrayList<>();

  /** 运行状态。 */
  private volatile boolean running;

  @Override
  public synchronized void start() {
    if (running) {
      return;
    }
    running = true;
    for (int i = 0; i < 2; i++) {
      workers.add(Thread.ofVirtual().name("dontskb-conversation-turn-" + i).start(this::poll));
    }
  }

  private void poll() {
    while (running && !Thread.currentThread().isInterrupted()) {
      try {
        Optional<ConversationTurnJob> job = queue.claim();
        if (job.isPresent()) {
          turns.process(job.get());
        } else {
          LockSupport.parkNanos(500_000_000L);
        }
      } catch (RuntimeException failure) {
        log.warn("会话首轮调度受阻，类别：{}", failure.getClass().getSimpleName());
        LockSupport.parkNanos(1_000_000_000L);
      }
    }
  }

  @Override
  public synchronized void stop() {
    running = false;
    workers.forEach(Thread::interrupt);
    workers.clear();
  }

  @Override
  public boolean isRunning() {
    return running;
  }
}
