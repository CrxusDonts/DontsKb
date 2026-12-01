package com.donts.backend.capture.infrastructure.worker;

import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 基于互斥锁与条件变量的后台抓取与 AI 理解工作线程唤醒器；记录待消费信号避免竞态丢失唤醒。
 */
@Component
public class InMemoryCaptureWorkerSignal implements CaptureWorkerSignal {
  /**
   * 快照通道互斥锁。
   */
  private final ReentrantLock snapshotLock = new ReentrantLock();

  /**
   * 快照通道条件变量。
   */
  private final Condition snapshotCondition = snapshotLock.newCondition();

  /**
   * 快照通道是否已有待消费唤醒信号。
   */
  private boolean snapshotSignaled;

  /**
   * AI 理解通道互斥锁。
   */
  private final ReentrantLock enrichmentLock = new ReentrantLock();

  /**
   * AI 理解通道条件变量。
   */
  private final Condition enrichmentCondition = enrichmentLock.newCondition();

  /**
   * AI 理解通道是否已有待消费唤醒信号。
   */
  private boolean enrichmentSignaled;

  @Override
  public void signalSnapshot() {
    snapshotLock.lock();
    try {
      snapshotSignaled = true;
      snapshotCondition.signalAll();
    } finally {
      snapshotLock.unlock();
    }
  }

  @Override
  public void signalEnrichment() {
    enrichmentLock.lock();
    try {
      enrichmentSignaled = true;
      enrichmentCondition.signalAll();
    } finally {
      enrichmentLock.unlock();
    }
  }

  @Override
  public void signalSnapshotAfterCommit() {
    afterCommit(this::signalSnapshot);
  }

  @Override
  public void signalEnrichmentAfterCommit() {
    afterCommit(this::signalEnrichment);
  }

  private static void afterCommit(Runnable signal) {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      signal.run();
      return;
    }
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCommit() {
            signal.run();
          }
        });
  }

  @Override
  public void awaitSnapshot(Duration timeout) throws InterruptedException {
    snapshotLock.lock();
    try {
      if (!snapshotSignaled) {
        snapshotCondition.await(timeout.toNanos(), TimeUnit.NANOSECONDS);
      }
      snapshotSignaled = false;
    } finally {
      snapshotLock.unlock();
    }
  }

  @Override
  public void awaitEnrichment(Duration timeout) throws InterruptedException {
    enrichmentLock.lock();
    try {
      if (!enrichmentSignaled) {
        enrichmentCondition.await(timeout.toNanos(), TimeUnit.NANOSECONDS);
      }
      enrichmentSignaled = false;
    } finally {
      enrichmentLock.unlock();
    }
  }
}
