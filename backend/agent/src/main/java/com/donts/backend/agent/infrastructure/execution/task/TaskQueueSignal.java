package com.donts.backend.agent.infrastructure.execution.task;

import java.time.Duration;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** 本进程任务提交后的合并唤醒提示，持久队列仍是领取权威。 */
@Component
public class TaskQueueSignal {
  /** 合并尚未消费的唤醒。 */
  private final Semaphore wake = new Semaphore(0);

  /** 只在事务成功提交后唤醒；无事务时直接唤醒。 */
  public void afterCommitWake() {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              signal();
            }
          });
    } else {
      signal();
    }
  }

  private void signal() {
    synchronized (wake) {
      if (wake.availablePermits() == 0) {
        wake.release();
      }
    }
  }

  public boolean await(Duration timeout) throws InterruptedException {
    return wake.tryAcquire(timeout.toNanos(), TimeUnit.NANOSECONDS);
  }
}
