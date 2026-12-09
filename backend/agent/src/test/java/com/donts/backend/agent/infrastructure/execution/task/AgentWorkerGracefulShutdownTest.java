package com.donts.backend.agent.infrastructure.execution.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.TaskRunner;
import com.donts.backend.agent.application.execution.port.DocumentWorkflowRunner;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.SmartLifecycle;

class AgentWorkerGracefulShutdownTest {
  @Test
  void stopCallbackWaitsForFinishingTransactionToExitWithoutInterruptingIt() throws Exception {
    TaskStore tasks = mock(TaskStore.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    AgentEngine engine = mock(AgentEngine.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);

    RunLease lease =
        RunLease.builder().ownerId("owner").sessionDigest("session").taskId("task-finish").build();
    when(tasks.claim()).thenReturn(Optional.of(lease), Optional.empty());

    CountDownLatch enteredEngine = new CountDownLatch(1);
    CountDownLatch enteredFinish = new CountDownLatch(1);
    CountDownLatch releaseFinish = new CountDownLatch(1);
    CountDownLatch finishCompleted = new CountDownLatch(1);
    AtomicBoolean finishInterrupted = new AtomicBoolean();

    when(engine.execute(any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              enteredEngine.countDown();
              try {
                new CountDownLatch(1).await();
              } catch (InterruptedException expected) {
                Thread.currentThread().interrupt();
                throw new CancellationException();
              }
              return null;
            });
    doAnswer(
            call -> {
              enteredFinish.countDown();
              try {
                releaseFinish.await();
              } catch (InterruptedException interrupted) {
                finishInterrupted.set(true);
              } finally {
                finishCompleted.countDown();
              }
              return null;
            })
        .when(tasks)
        .finish(eq(lease), isNull(), anyString());

    AgentWorker worker =
        new AgentWorker(tasks, streams, runner(tasks, engine, identity), null, null);
    assertThat(worker.getPhase()).isEqualTo(SmartLifecycle.DEFAULT_PHASE);

    worker.start();
    try {
      assertThat(enteredEngine.await(3, TimeUnit.SECONDS)).isTrue();
      CountDownLatch callbackFired = new CountDownLatch(1);
      worker.stop(callbackFired::countDown, Duration.ofSeconds(5));

      assertThat(enteredFinish.await(3, TimeUnit.SECONDS)).isTrue();
      // 收尾事务仍在进行时，SmartLifecycle.stop(Runnable) 回调不得提前触发。
      assertThat(callbackFired.await(150, TimeUnit.MILLISECONDS)).isFalse();

      releaseFinish.countDown();
      assertThat(finishCompleted.await(3, TimeUnit.SECONDS)).isTrue();
      assertThat(callbackFired.await(3, TimeUnit.SECONDS)).isTrue();
      assertThat(finishInterrupted.get()).isFalse();
      assertThat(worker.isRunning()).isFalse();
    } finally {
      releaseFinish.countDown();
      worker.stop();
    }
  }

  @Test
  void stopCallbackStillRunsAfterBoundedTimeoutWhenExecutionStalls() throws Exception {
    TaskStore tasks = mock(TaskStore.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    AgentEngine engine = mock(AgentEngine.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);

    RunLease lease =
        RunLease.builder().ownerId("owner").sessionDigest("session").taskId("task-stuck").build();
    when(tasks.claim()).thenReturn(Optional.of(lease), Optional.empty());

    CountDownLatch entered = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    when(engine.execute(any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              entered.countDown();
              while (release.getCount() > 0) {
                try {
                  release.await();
                } catch (InterruptedException ignored) {
                  // 模拟不可中断阻塞，验证有界等待不会无限卡死停机。
                }
              }
              return null;
            });

    AgentWorker worker =
        new AgentWorker(tasks, streams, runner(tasks, engine, identity), null, null);
    worker.start();
    try {
      assertThat(entered.await(3, TimeUnit.SECONDS)).isTrue();
      CountDownLatch callbackFired = new CountDownLatch(1);
      worker.stop(callbackFired::countDown, Duration.ofMillis(120));
      assertThat(callbackFired.await(2, TimeUnit.SECONDS)).isTrue();
    } finally {
      release.countDown();
      worker.stop();
    }
  }

  @SuppressWarnings("unchecked")
  private static TaskRunner runner(
      TaskStore tasks, AgentEngine engine, ExecutionIdentity identity) {
    TaskDelivery delivery = mock(TaskDelivery.class);
    when(delivery.ensureRequirements(any())).thenReturn(List.of());
    when(tasks.loadRunInput(any()))
        .thenAnswer(inv -> RunInput.builder().lease(inv.getArgument(0)).goal("goal").build());
    ObjectProvider<DocumentWorkflowRunner> workflows = mock(ObjectProvider.class);
    return new TaskRunner(tasks, delivery, engine, workflows, identity, new LoopProgressGuard());
  }
}
