package com.donts.backend.agent.infrastructure.execution.task;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.Callable;
import java.util.concurrent.FutureTask;
import java.util.concurrent.RunnableFuture;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** 提交前限制八个执行和六十四个等待项的虚拟线程执行器。 */
public class BoundedAgentIo extends ThreadPoolExecutor implements AutoCloseable {
  public BoundedAgentIo() {
    super(
        8,
        8,
        0,
        TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(64),
        Thread.ofVirtual().name("dontskb-agent-io-", 0).factory(),
        new AbortPolicy());
  }

  @Override
  protected <T> RunnableFuture<T> newTaskFor(Callable<T> callable) {
    return new FutureTask<>(callable) {
      @Override
      protected void done() {
        if (isCancelled()) {
          remove(this);
        }
      }
    };
  }

  @Override
  protected <T> RunnableFuture<T> newTaskFor(Runnable runnable, T result) {
    return new FutureTask<>(runnable, result) {
      @Override
      protected void done() {
        if (isCancelled()) {
          remove(this);
        }
      }
    };
  }

  @Override
  public void close() {
    shutdownNow();
  }
}
